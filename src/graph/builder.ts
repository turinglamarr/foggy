import { StateGraph, END } from "@langchain/langgraph";
import { MemorySaver } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph-checkpoint";
import { InvestigationState } from "../types/state.js";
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

export const buildInvestigationGraph = (options: GraphBuilderOptions) => {
  const { llmClient, telemetryClient, checkpointer, useCheckpointing = false } = options;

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
      "fetch_telemetry",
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
    return workflow.compile({ checkpointer });
  }

  if (useCheckpointing) {
    const memorySaver = new MemorySaver();
    return workflow.compile({ checkpointer: memorySaver });
  }

  return workflow.compile();
};
