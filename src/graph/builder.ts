import { StateGraph, END, GraphRecursionError } from "@langchain/langgraph";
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
import { GRAPH_RECURSION_LIMIT } from "../config.js";
import {
  createLangfuseExporterFromEnv,
  type TraceExporter,
} from "../trace/index.js";

export interface GraphBuilderOptions {
  readonly llmClient: LlmClient;
  readonly telemetryClient: TelemetryClient;
  readonly checkpointer?: BaseCheckpointSaver;
  readonly useCheckpointing?: boolean;
  readonly traceExporter?: TraceExporter | null;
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
    session_project_id: options.sessionProjectId,
  },
  recursionLimit: GRAPH_RECURSION_LIMIT,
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
}

interface WrappedGraph {
  readonly invoke: (
    input: Partial<InvestigationStateType>,
    config?: InvokeConfig
  ) => Promise<InvestigationStateType>;
  readonly getState: (
    config: InvokeConfig
  ) => Promise<{
    readonly values: InvestigationStateType;
  }>;
  readonly stream: (
    input: Partial<InvestigationStateType>,
    config?: InvokeConfig
  ) => AsyncIterable<InvestigationStateType>;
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

const requireSessionProjectId = (sessionProjectId: string): string => {
  if (sessionProjectId.trim().length === 0) {
    throw new Error("Session project ID cannot be empty");
  }
  return sessionProjectId;
};

const requireValidThreadId = (rawThreadId: string): string => {
  const threadValidation = validateThreadId(rawThreadId);
  if (!threadValidation.valid) {
    throw new Error(`Invalid thread ID: ${threadValidation.error}`);
  }
  return rawThreadId;
};

const scopeThreadId = (
  rawThreadId: string,
  sessionProjectId: string,
  hasCheckpointer: boolean
): string => {
  const validThreadId = requireValidThreadId(rawThreadId);
  if (!hasCheckpointer) {
    return validThreadId;
  }

  return buildCheckpointKey(
    requireSessionProjectId(sessionProjectId),
    validThreadId
  );
};

const resolveRecursionLimit = (requested: number | undefined): number =>
  requested === undefined
    ? GRAPH_RECURSION_LIMIT
    : Math.max(GRAPH_RECURSION_LIMIT, requested);

const omitStreamMode = (config: InvokeConfig | undefined): InvokeConfig =>
  config === undefined
    ? {}
    : Object.fromEntries(
        Object.entries(config).filter(([key]) => key !== "streamMode")
      );

const omitCallerTrace = (
  input: Partial<InvestigationStateType>
): Partial<InvestigationStateType> =>
  Object.fromEntries(
    Object.entries(input).filter(([key]) => key !== "trace")
  ) as Partial<InvestigationStateType>;

const buildScopedConfig = (
  input: Partial<InvestigationStateType> | undefined,
  config: InvokeConfig | undefined,
  hasCheckpointer: boolean
): InvokeConfig => {
  const invokeConfig = omitStreamMode(config);
  const rawThreadId =
    invokeConfig.configurable?.thread_id ?? input?.threadId ?? "";
  const sessionProjectId = requireSessionProjectId(
    readSessionProjectId(input, invokeConfig)
  );
  const scopedThreadId = scopeThreadId(
    rawThreadId,
    sessionProjectId,
    hasCheckpointer
  );

  return {
    ...invokeConfig,
    configurable: {
      ...invokeConfig.configurable,
      thread_id: scopedThreadId,
      session_project_id: sessionProjectId,
    },
    recursionLimit: resolveRecursionLimit(invokeConfig.recursionLimit),
  };
};

const isRecursionError = (error: unknown): boolean =>
  error instanceof GraphRecursionError ||
  (error instanceof Error && error.name === "GraphRecursionError");

const buildFailClosedState = (
  input: Partial<InvestigationStateType>
): InvestigationStateType => {
  const blockedState: InvestigationStateType = {
    threadId: input.threadId ?? "unknown_thread",
    projectId: input.projectId ?? input.sessionProjectId ?? "unknown_project",
    sessionProjectId: input.sessionProjectId ?? "",
    ownerProjectId: input.sessionProjectId ?? "",
    query: input.query ?? "",
    timeWindow: input.timeWindow ?? { fromDate: "", toDate: "" },
    intent: input.intent ?? { metrics: [] },
    rollups: [],
    anomalies: [],
    retrievedDocs: [],
    diagnosis: null,
    a2uiPayload: null,
    stepCount: input.stepCount ?? 0,
    retryCount: {},
    synthesisAttempts: input.synthesisAttempts ?? 0,
    validationFeedback: "Graph recursion limit exceeded",
    guardrailStatus: "blocked",
    guardrailViolations: ["Graph recursion limit exceeded"],
    degraded: false,
    degradedReason: null,
    trace: [],
  };

  const formatted = formatA2uiCardsNode(blockedState);
  return {
    ...blockedState,
    a2uiPayload: formatted.a2uiPayload ?? null,
  };
};

const exportCompletedRun = async (
  traceExporter: TraceExporter | null,
  finalState: InvestigationStateType
): Promise<void> => {
  if (traceExporter === null) {
    return;
  }

  try {
    await traceExporter.exportRun(finalState);
  } catch {
    return;
  }
};

const wrapGraphWithTenantScoping = (
  compiledGraph: CompiledGraphLike,
  hasCheckpointer: boolean,
  traceExporter: TraceExporter | null
): WrappedGraph => {
  const wrappedInvoke = async (
    input: Partial<InvestigationStateType>,
    config?: InvokeConfig
  ): Promise<InvestigationStateType> => {
    const safeInput = omitCallerTrace(input);
    const scopedConfig = buildScopedConfig(safeInput, config, hasCheckpointer);

    try {
      const finalState = (await compiledGraph.invoke(
        safeInput,
        scopedConfig
      )) as InvestigationStateType;
      await exportCompletedRun(traceExporter, finalState);
      return finalState;
    } catch (error) {
      if (isRecursionError(error)) {
        const failClosedState = buildFailClosedState(safeInput);
        await exportCompletedRun(traceExporter, failClosedState);
        return failClosedState;
      }
      throw error;
    }
  };

  const wrappedGetState = async (
    config: InvokeConfig
  ): Promise<{ readonly values: InvestigationStateType }> => {
    const rawThreadId = requireValidThreadId(config.configurable?.thread_id ?? "");
    const sessionProjectId = requireSessionProjectId(
      typeof config.configurable?.session_project_id === "string"
        ? config.configurable.session_project_id
        : ""
    );
    const scopedThreadId = hasCheckpointer
      ? buildCheckpointKey(sessionProjectId, rawThreadId)
      : rawThreadId;

    return compiledGraph.getState({
      ...config,
      configurable: {
        ...config.configurable,
        thread_id: scopedThreadId,
        session_project_id: sessionProjectId,
      },
    });
  };

  const wrappedStream = (
    input: Partial<InvestigationStateType>,
    config?: InvokeConfig
  ): AsyncIterable<InvestigationStateType> => {
    buildScopedConfig(input, config, hasCheckpointer);

    return {
      async *[Symbol.asyncIterator]() {
        const finalState = await wrappedInvoke(input, config);
        yield finalState;
      },
    };
  };

  return {
    invoke: wrappedInvoke,
    getState: wrappedGetState,
    stream: wrappedStream,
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

  const traceExporter =
    options.traceExporter !== undefined
      ? options.traceExporter
      : createLangfuseExporterFromEnv();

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
      true,
      traceExporter
    );
  }

  if (useCheckpointing) {
    const memorySaver = new MemorySaver();
    const compiled = workflow.compile({ checkpointer: memorySaver });
    return wrapGraphWithTenantScoping(
      compiled as unknown as CompiledGraphLike,
      true,
      traceExporter
    );
  }

  const compiled = workflow.compile();
  return wrapGraphWithTenantScoping(
    compiled as unknown as CompiledGraphLike,
    false,
    traceExporter
  );
};
