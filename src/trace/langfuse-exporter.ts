import { randomUUID } from "node:crypto";
import type { InvestigationStateType } from "../types/state.js";
import type { TraceEvent } from "../types/diagnosis.js";
import { redactSecrets, validateHttpsUrl } from "../security/index.js";

export const DEFAULT_LANGFUSE_BASE_URL = "https://cloud.langfuse.com";
export const DEFAULT_LANGFUSE_TIMEOUT_MS = 5000;

const IPV4_PATTERN = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi;

export interface LangfuseConfig {
  readonly publicKey: string;
  readonly secretKey: string;
  readonly baseUrl: string;
}

export interface LangfuseExporterOptions extends LangfuseConfig {
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export interface TraceExportSuccess {
  readonly exported: true;
}

export interface TraceExportFailure {
  readonly exported: false;
  readonly reason: string;
}

export type TraceExportResult = TraceExportSuccess | TraceExportFailure;

export interface TraceExporter {
  readonly exportRun: (
    state: InvestigationStateType
  ) => Promise<TraceExportResult>;
}

interface LangfuseIngestionEvent {
  readonly id: string;
  readonly timestamp: string;
  readonly type: "trace-create" | "span-create";
  readonly body: Readonly<Record<string, unknown>>;
}

const readTrimmedEnv = (env: NodeJS.ProcessEnv, key: string): string =>
  (env[key] ?? "").trim();

const isBlank = (value: string): boolean => value.length === 0;

export const readLangfuseConfig = (
  env: NodeJS.ProcessEnv = process.env
): LangfuseConfig | null => {
  const publicKey = readTrimmedEnv(env, "LANGFUSE_PUBLIC_KEY");
  const secretKey = readTrimmedEnv(env, "LANGFUSE_SECRET_KEY");
  if (isBlank(publicKey) || isBlank(secretKey)) {
    return null;
  }

  const configuredBaseUrl = readTrimmedEnv(env, "LANGFUSE_BASE_URL");
  const baseUrl = isBlank(configuredBaseUrl)
    ? DEFAULT_LANGFUSE_BASE_URL
    : configuredBaseUrl;

  return { publicKey, secretKey, baseUrl };
};

const redactTelemetryString = (value: string): string =>
  redactSecrets(value).replace(URL_PATTERN, "[REDACTED_URL]").replace(
    IPV4_PATTERN,
    "[REDACTED_IP]"
  );

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const redactForTelemetry = (value: unknown): unknown => {
  if (typeof value === "string") {
    return redactTelemetryString(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactForTelemetry(item));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        redactForTelemetry(nested),
      ])
    );
  }

  return value;
};

const stripKnownSecrets = (
  text: string,
  secrets: readonly string[]
): string =>
  secrets.reduce((result, secret) => {
    if (secret.length === 0) {
      return result;
    }
    return result.split(secret).join("[REDACTED_SECRET]");
  }, text);

const sanitizeExportReason = (
  reason: string,
  publicKey: string,
  secretKey: string
): string => {
  const withoutAuth = reason
    .replace(/Authorization\s*[:=]\s*\S+/gi, "Authorization: [REDACTED_SECRET]")
    .replace(/Basic\s+[A-Za-z0-9+/=]+/g, "Basic [REDACTED_SECRET]");
  const withoutKeys = stripKnownSecrets(withoutAuth, [secretKey, publicKey]);
  return redactTelemetryString(withoutKeys);
};

const requireSafeOrigin = (baseUrl: string): string => {
  const validation = validateHttpsUrl(baseUrl);
  if (!validation.valid) {
    throw new Error(
      `Invalid LANGFUSE_BASE_URL: ${validation.error ?? "unsafe URL"}`
    );
  }

  return new URL(baseUrl).origin;
};

const encodeBasicAuth = (publicKey: string, secretKey: string): string =>
  Buffer.from(`${publicKey}:${secretKey}`, "utf8").toString("base64");

const resolveTraceId = (state: InvestigationStateType): string =>
  state.trace[0]?.traceId ?? `tr_${randomUUID()}`;

const addDuration = (timestamp: string, durationMs: number): string => {
  const startMs = Date.parse(timestamp);
  if (Number.isNaN(startMs)) {
    return timestamp;
  }
  return new Date(startMs + durationMs).toISOString();
};

const buildInputSummary = (state: InvestigationStateType): unknown =>
  redactForTelemetry({
    query: state.query,
    projectId: state.projectId,
    sessionProjectId: state.sessionProjectId,
    timeWindow: state.timeWindow,
    intent: state.intent,
  });

const exportableDiagnosis = (
  state: InvestigationStateType
): InvestigationStateType["diagnosis"] =>
  state.guardrailStatus === "passed" ? state.diagnosis : null;

const buildOutputSummary = (state: InvestigationStateType): unknown =>
  redactForTelemetry({
    guardrailStatus: state.guardrailStatus,
    guardrailViolations: state.guardrailViolations,
    degraded: state.degraded,
    degradedReason: state.degradedReason,
    diagnosis: exportableDiagnosis(state),
    a2uiPayload: state.a2uiPayload,
  });

const buildTraceMetadata = (
  state: InvestigationStateType
): unknown =>
  redactForTelemetry({
    sessionProjectId: state.sessionProjectId,
    threadId: state.threadId,
    guardrailStatus: state.guardrailStatus,
    stepCount: state.stepCount,
    degraded: state.degraded,
  });

const buildTraceCreateEvent = (
  state: InvestigationStateType,
  traceId: string,
  timestamp: string
): LangfuseIngestionEvent => ({
  id: randomUUID(),
  timestamp,
  type: "trace-create",
  body: {
    id: traceId,
    timestamp,
    name: "foggy.investigation",
    input: buildInputSummary(state),
    output: buildOutputSummary(state),
    sessionId: state.threadId,
    tags: [state.sessionProjectId, state.guardrailStatus],
    metadata: buildTraceMetadata(state),
  },
});

const buildSpanMetadata = (event: TraceEvent): unknown =>
  redactForTelemetry({
    latencyMs: event.durationMs,
    status: event.status,
    promptTokens: event.promptTokens,
    completionTokens: event.completionTokens,
    retryAttempt: event.retryAttempt,
    projectId: event.projectId,
    threadId: event.threadId,
  });

const buildSpanBody = (
  event: TraceEvent,
  traceId: string,
  index: number
): Readonly<Record<string, unknown>> => {
  const baseBody = {
    id: `${traceId}_${index}_${event.node}`,
    traceId,
    name: event.node,
    startTime: event.timestamp,
    endTime: addDuration(event.timestamp, event.durationMs),
    metadata: buildSpanMetadata(event),
    level: event.status === "error" ? "ERROR" : "DEFAULT",
  };

  if (event.error === undefined) {
    return baseBody;
  }

  return {
    ...baseBody,
    statusMessage: redactTelemetryString(event.error),
  };
};

const buildSpanCreateEvent = (
  event: TraceEvent,
  traceId: string,
  index: number
): LangfuseIngestionEvent => ({
  id: randomUUID(),
  timestamp: event.timestamp,
  type: "span-create",
  body: buildSpanBody(event, traceId, index),
});

export const buildLangfuseIngestionBatch = (
  state: InvestigationStateType
): readonly LangfuseIngestionEvent[] => {
  const timestamp = new Date().toISOString();
  const traceId = resolveTraceId(state);
  const traceEvent = buildTraceCreateEvent(state, traceId, timestamp);
  const spanEvents = state.trace.map((event, index) =>
    buildSpanCreateEvent(event, traceId, index)
  );
  return [traceEvent, ...spanEvents];
};

const resolveTimeoutMs = (timeoutMs: number | undefined): number =>
  timeoutMs === undefined ? DEFAULT_LANGFUSE_TIMEOUT_MS : timeoutMs;

const resolveFetchImpl = (fetchImpl: typeof fetch | undefined): typeof fetch =>
  fetchImpl ?? globalThis.fetch;

export const createLangfuseExporter = (
  options: LangfuseExporterOptions
): TraceExporter => {
  const origin = requireSafeOrigin(options.baseUrl);
  const ingestionUrl = `${origin}/api/public/ingestion`;
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);
  const fetchImpl = resolveFetchImpl(options.fetchImpl);
  const authorization = `Basic ${encodeBasicAuth(options.publicKey, options.secretKey)}`;

  return {
    exportRun: async (
      state: InvestigationStateType
    ): Promise<TraceExportResult> => {
      try {
        const batch = buildLangfuseIngestionBatch(state);
        const response = await fetchImpl(ingestionUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: authorization,
          },
          body: JSON.stringify({ batch }),
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (!response.ok) {
          return {
            exported: false,
            reason: sanitizeExportReason(
              `Langfuse ingestion failed (HTTP ${response.status})`,
              options.publicKey,
              options.secretKey
            ),
          };
        }

        return { exported: true };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Langfuse export failed";
        return {
          exported: false,
          reason: sanitizeExportReason(
            message,
            options.publicKey,
            options.secretKey
          ),
        };
      }
    },
  };
};

export const createLangfuseExporterFromEnv = (
  env: NodeJS.ProcessEnv = process.env,
  options?: {
    readonly timeoutMs?: number;
    readonly fetchImpl?: typeof fetch;
  }
): TraceExporter | null => {
  const config = readLangfuseConfig(env);
  if (config === null) {
    return null;
  }

  const validation = validateHttpsUrl(config.baseUrl);
  if (!validation.valid) {
    return null;
  }

  return createLangfuseExporter({
    publicKey: config.publicKey,
    secretKey: config.secretKey,
    baseUrl: config.baseUrl,
    ...(options?.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options?.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  });
};
