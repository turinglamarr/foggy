import type { TraceEvent } from "../types/diagnosis.js";

export {
  DEFAULT_LANGFUSE_BASE_URL,
  DEFAULT_LANGFUSE_TIMEOUT_MS,
  readLangfuseConfig,
  redactForTelemetry,
  categorizeGuardrailViolation,
  buildLangfuseIngestionBatch,
  createLangfuseExporter,
  createLangfuseExporterFromEnv,
} from "./langfuse-exporter.js";
export type {
  LangfuseConfig,
  LangfuseExporterOptions,
  TraceExporter,
  TraceExportResult,
  TraceExportSuccess,
  TraceExportFailure,
} from "./langfuse-exporter.js";

export interface TraceContext {
  readonly traceId: string;
  readonly threadId: string;
  readonly projectId: string;
}

let traceIdCounter = 0;

export const generateTraceId = (): string => {
  traceIdCounter = traceIdCounter + 1;
  const timestamp = Date.now().toString(36);
  const counter = traceIdCounter.toString(36).padStart(4, "0");
  const random = Math.random().toString(36).slice(2, 8);
  return `tr_${timestamp}_${counter}_${random}`;
};

export const createTraceEvent = (
  context: TraceContext,
  node: string,
  durationMs: number,
  status: "success" | "error" | "skipped",
  options?: {
    readonly promptTokens?: number;
    readonly completionTokens?: number;
    readonly retryAttempt?: number;
    readonly error?: string;
  }
): TraceEvent => ({
  traceId: context.traceId,
  threadId: context.threadId,
  projectId: context.projectId,
  node,
  durationMs,
  promptTokens: options?.promptTokens ?? 0,
  completionTokens: options?.completionTokens ?? 0,
  retryAttempt: options?.retryAttempt ?? 0,
  status,
  error: options?.error,
  timestamp: new Date().toISOString(),
});

export interface TraceSummary {
  readonly traceId: string;
  readonly threadId: string;
  readonly projectId: string;
  readonly totalDurationMs: number;
  readonly totalPromptTokens: number;
  readonly totalCompletionTokens: number;
  readonly nodeCount: number;
  readonly errorCount: number;
  readonly nodes: readonly {
    readonly name: string;
    readonly durationMs: number;
    readonly status: string;
  }[];
}

export const summarizeTrace = (
  events: readonly TraceEvent[]
): TraceSummary | null => {
  const firstEvent = events[0];
  if (firstEvent === undefined) {
    return null;
  }

  const totalDurationMs = events.reduce((sum, e) => sum + e.durationMs, 0);
  const totalPromptTokens = events.reduce((sum, e) => sum + e.promptTokens, 0);
  const totalCompletionTokens = events.reduce(
    (sum, e) => sum + e.completionTokens,
    0
  );
  const errorCount = events.filter((e) => e.status === "error").length;

  const nodes = events.map((e) => ({
    name: e.node,
    durationMs: e.durationMs,
    status: e.status,
  }));

  return {
    traceId: firstEvent.traceId,
    threadId: firstEvent.threadId,
    projectId: firstEvent.projectId,
    totalDurationMs,
    totalPromptTokens,
    totalCompletionTokens,
    nodeCount: events.length,
    errorCount,
    nodes,
  };
};
