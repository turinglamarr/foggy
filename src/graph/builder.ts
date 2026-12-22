import { StateGraph, END } from "@langchain/langgraph";
import { MemorySaver } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph-checkpoint";
import { InvestigationState, type InvestigationStateType } from "../types/state.js";
import type { LlmClient } from "../llm/types.js";
import type { TelemetryClient } from "../telemetry/types.js";
import {
  inputGuardrailNode,
  inputGuardrailRouting,
  createPlanInvestigationNode,
  createFetchTelemetryNode,
  fetchTelemetryRouting,
  detectAnomaliesNode,
  retrieveRunbooksNode,
  createSynthesizeDiagnosisNode,
  outputGuardrailNode,
  outputGuardrailRouting,
  degradedReportNode,
  formatA2uiCardsNode,
} from "../nodes/index.js";
import { validateThreadId, buildCheckpointKey } from "../security/index.js";
import { MAX_STEPS } from "../config.js";

export interface GraphBuilderOptions {
  readonly llmClient: LlmClient;
  readonly telemetryClient: TelemetryClient;
  readonly checkpointer?: BaseCheckpointSaver;
  readonly useCheckpointing?: boolean;
}

export interface InvokeOptions {
  readonly threadId: string;
  readonly sessionProjectId: string;
}

export const validateInvokeOptions = (options: InvokeOptions): void => {
  const threadValidation = validateThreadId(options.threadId);
  if (!threadValidation.valid) {
    throw new Error(`Invalid thread ID: ${threadValidation.error}`);
  }

  if (options.sessionProjectId.trim().length === 0) {
    throw new Error("Session project ID cannot be empty");
  }
};

export const buildCheckpointConfig = (options: InvokeOptions) => ({
  configurable: {
    thread_id: buildCheckpointKey(options.sessionProjectId, options.threadId),
  },
  recursionLimit: MAX_STEPS + 1,
});

interface InvokeConfig {
  readonly configurable?: {
    readonly thread_id?: string;
    readonly session_project_id?: string;
    readonly [key: string]: unknown;
  };
  readonly recursionLimit?: number;
  readonly [key: string]: unknown;
}

interface CompiledGraphLike {
  readonly invoke: (
    input: Partial<InvestigationStateType>,
    config?: InvokeConfig
  ) => Promise<unknown>;
  readonly getState: (config: InvokeConfig) => Promise<{
    readonly values: InvestigationStateType;
  }>;
  readonly stream: CompiledGraphLikeStream;
}

type CompiledGraphLikeStream = (
  input: Partial<InvestigationStateType>,
  config?: InvokeConfig
) => unknown;

interface WrappedGraph {
  readonly invoke: (
    input: Partial<InvestigationStateType>,
    config?: InvokeConfig
  ) => Promise<InvestigationStateType>;
  readonly getState: CompiledGraphLike["getState"];
  readonly stream: CompiledGraphLike["stream"];
}

const readSessionProjectId = (
  input: Partial<InvestigationStateType> | undefined,
  config: InvokeConfig | undefined
): string => {
  const fromInput = input?.sessionProjectId ?? "";
  if (fromInput.trim().length > 0) {
    return fromInput;
  }

  const fromConfig = config?.configurable?.session_project_id;
  return typeof fromConfig === "string" ? fromConfig : "";
};

const scopeThreadId = (
  rawThreadId: string,
  sessionProjectId: string,
  hasCheckpointer: boolean
): string => {
  const threadValidation = validateThreadId(rawThreadId);
  if (!threadValidation.valid) {
    throw new Error(`Invalid thread ID: ${threadValidation.error}`);
  }

  if (!hasCheckpointer) {
    return rawThreadId;
  }

  if (sessionProjectId.trim().length === 0) {
    throw new Error("Session project ID cannot be empty");
  }

  return buildCheckpointKey(sessionProjectId, rawThreadId);
};

const wrapGraphWithTenantScoping = (
  compiledGraph: CompiledGraphLike,
  hasCheckpointer: boolean
): WrappedGraph => {
  const threadSessions = new Map<string, string>();

  const wrappedInvoke = async (
    input: Partial<InvestigationStateType>,
    config?: InvokeConfig
  ): Promise<InvestigationStateType> => {
    const rawThreadId = config?.configurable?.thread_id ?? input.threadId ?? "";
    const sessionProjectId = readSessionProjectId(input, config);
    const scopedThreadId = scopeThreadId(
      rawThreadId,
      sessionProjectId,
      hasCheckpointer
    );

    if (hasCheckpointer) {
      threadSessions.set(rawThreadId, sessionProjectId);
    }

    const scopedConfig: InvokeConfig = {
      ...config,
      configurable: {
        ...config?.configurable,
        thread_id: scopedThreadId,
      },
      recursionLimit: config?.recursionLimit ?? MAX_STEPS + 1,
    };

    return compiledGraph.invoke(
      input,
      scopedConfig
    ) as Promise<InvestigationStateType>;
  };

  const wrappedGetState: CompiledGraphLike["getState"] = ((
    config: InvokeConfig
  ) => {
    const rawThreadId = config.configurable?.thread_id ?? "";
    const sessionProjectId =
      readSessionProjectId(undefined, config) ||
      threadSessions.get(rawThreadId) ||
      "";
    const scopedThreadId = hasCheckpointer
      ? scopeThreadId(rawThreadId, sessionProjectId, true)
      : rawThreadId;

    return compiledGraph.getState({
      ...config,
      configurable: {
        ...config.configurable,
        thread_id: scopedThreadId,
      },
    });
  }) as CompiledGraphLike["getState"];

  return {
    invoke: wrappedInvoke,
    getState: wrappedGetState,
    stream: (input, config) => compiledGraph.stream(input, config),
  };
};

export const buildInvestigationGraph = (
  options: GraphBuilderOptions
): WrappedGraph => {
  const {
    llmClient,
    telemetryClient,
    checkpointer,
    useCheckpointing = false,
  } = options;

  const planInvestigationNode = createPlanInvestigationNode(llmClient);
  const fetchTelemetryNode = createFetchTelemetryNode(telemetryClient);
  const synthesizeDiagnosisNode = createSynthesizeDiagnosisNode(llmClient);

  const workflow = new StateGraph(InvestigationState)
    .addNode("input_guardrail", inputGuardrailNode)
    .addNode("plan_investigation", planInvestigationNode)
    .addNode("fetch_telemetry", fetchTelemetryNode)
    .addNode("detect_anomalies", detectAnomaliesNode)
    .addNode("retrieve_runbooks", retrieveRunbooksNode)
    .addNode("synthesize_diagnosis", synthesizeDiagnosisNode)
    .addNode("output_guardrail", outputGuardrailNode)
    .addNode("degraded_report", degradedReportNode)
    .addNode("format_a2ui_cards", formatA2uiCardsNode)
    .addEdge("__start__", "input_guardrail")
    .addConditionalEdges("input_guardrail", inputGuardrailRouting, [
      "plan_investigation",
      "format_a2ui_cards",
    ])
    .addEdge("plan_investigation", "fetch_telemetry")
    .addConditionalEdges("fetch_telemetry", fetchTelemetryRouting, [
      "detect_anomalies",
      "degraded_report",
    ])
    .addEdge("detect_anomalies", "retrieve_runbooks")
    .addEdge("retrieve_runbooks", "synthesize_diagnosis")
    .addEdge("synthesize_diagnosis", "output_guardrail")
    .addConditionalEdges("output_guardrail", outputGuardrailRouting, [
      "synthesize_diagnosis",
      "format_a2ui_cards",
    ])
    .addEdge("degraded_report", "format_a2ui_cards")
    .addEdge("format_a2ui_cards", END);

  if (checkpointer !== undefined) {
    const compiled = workflow.compile({ checkpointer });
    return wrapGraphWithTenantScoping(
      compiled as unknown as CompiledGraphLike,
      true
    );
  }

  if (useCheckpointing) {
    const memorySaver = new MemorySaver();
    const compiled = workflow.compile({ checkpointer: memorySaver });
    return wrapGraphWithTenantScoping(
      compiled as unknown as CompiledGraphLike,
      true
    );
  }

  const compiled = workflow.compile();
  return wrapGraphWithTenantScoping(
    compiled as unknown as CompiledGraphLike,
    false
  );
};
