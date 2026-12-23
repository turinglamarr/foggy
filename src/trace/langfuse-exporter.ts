import { randomUUID } from "node:crypto";
import type { InvestigationStateType } from "../types/state.js";
import type { TraceEvent } from "../types/diagnosis.js";
import { redactSecrets, validateHttpsUrl } from "../security/index.js";

export const DEFAULT_LANGFUSE_BASE_URL = "https://cloud.langfuse.com";
export const DEFAULT_LANGFUSE_TIMEOUT_MS = 5000;

const IPV4_PATTERN = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi;
const LANGFUSE_KEY_PATTERN = /\b[ps]k-lf-[A-Za-z0-9-]+/gi;
const BASIC_AUTH_PATTERN = /\bBasic\s+[A-Za-z0-9+/]{8,}={0,2}/g;
const AUTHORIZATION_PATTERN = /Authorization\s*[:=]\s*\S+/gi;
const TRACE_ID_PATTERN = /^tr_[A-Za-z0-9_-]+$/;

export const KNOWN_FOGGY_GRAPH_NODES: ReadonlySet<string> = new Set([
  "input_guardrail",
  "plan_investigation",
  "fetch_telemetry",
  "detect_anomalies",
  "retrieve_runbooks",
  "synthesize_diagnosis",
  "output_guardrail",
  "degraded_report",
  "format_a2ui_cards",
]);

const GUARDRAIL_NODES: ReadonlySet<string> = new Set([
  "input_guardrail",
  "output_guardrail",
]);

const VIOLATION_CATEGORY_MATCHERS: readonly {
  readonly category: string;
  readonly pattern: RegExp;
}[] = [
  { category: "hallucinated_citation", pattern: /hallucinat|missing citations/i },
  { category: "ungrounded_numeric", pattern: /ungrounded numeric/i },
  { category: "pii_or_secret", pattern: /\bpii\b|secrets? detected/i },
  { category: "prompt_injection", pattern: /prompt injection|injection attempt/i },
  { category: "tenant_mismatch", pattern: /cross-tenant|owner mismatch/i },
  { category: "step_limit", pattern: /step limit|recursion limit/i },
  {
    category: "schema_invalid",
    pattern: /invalid diagnosis schema|diagnosis is null|query too long|projectid is empty/i,
  },
];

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

const normalizeKnownSecrets = (
  secrets: readonly string[]
): readonly string[] =>
  [...secrets]
    .filter((secret) => secret.length > 0)
    .sort((left, right) => right.length - left.length);

const stripKnownSecrets = (
  text: string,
  secrets: readonly string[]
): string =>
  normalizeKnownSecrets(secrets).reduce(
    (result, secret) => result.split(secret).join("[REDACTED_SECRET]"),
    text
  );

const redactLangfuseAuthMaterial = (value: string): string =>
  value
    .replace(LANGFUSE_KEY_PATTERN, "[REDACTED_KEY]")
    .replace(BASIC_AUTH_PATTERN, "Basic [REDACTED_SECRET]")
    .replace(AUTHORIZATION_PATTERN, "Authorization: [REDACTED_SECRET]");

export const redactTelemetryString = (
  value: string,
  knownSecrets: readonly string[] = []
): string =>
  redactSecrets(redactLangfuseAuthMaterial(stripKnownSecrets(value, knownSecrets)))
    .replace(URL_PATTERN, "[REDACTED_URL]")
    .replace(IPV4_PATTERN, "[REDACTED_IP]");

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const redactForTelemetry = (
  value: unknown,
  knownSecrets: readonly string[] = []
): unknown => {
  if (typeof value === "string") {
    return redactTelemetryString(value, knownSecrets);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactForTelemetry(item, knownSecrets));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        redactTelemetryString(key, knownSecrets),
        redactForTelemetry(nested, knownSecrets),
      ])
    );
  }

  return value;
};

export const categorizeGuardrailViolation = (violation: string): string =>
  VIOLATION_CATEGORY_MATCHERS.find((matcher) => matcher.pattern.test(violation))
    ?.category ?? "guardrail_violation";

const uniqueViolationCategories = (
  violations: readonly string[]
): readonly string[] => {
  const categories = violations.map(categorizeGuardrailViolation);
  const deduped = categories.filter(
    (category, index) => categories.indexOf(category) === index
  );
  return deduped.length > 0 ? deduped : ["guardrail_violation"];
};

const summarizeViolationCategories = (
  violations: readonly string[]
): string => uniqueViolationCategories(violations).join(", ");

const sanitizeExportReason = (
  reason: string,
  knownSecrets: readonly string[]
): string => redactTelemetryString(reason, knownSecrets);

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

const isKnownFoggyNode = (node: string): boolean =>
  KNOWN_FOGGY_GRAPH_NODES.has(node);

const filterKnownTraceEvents = (
  trace: readonly TraceEvent[]
): readonly TraceEvent[] => trace.filter((event) => isKnownFoggyNode(event.node));

const isValidTraceId = (traceId: string): boolean =>
  TRACE_ID_PATTERN.test(traceId);

const resolveTraceId = (
  trace: readonly TraceEvent[],
  knownSecrets: readonly string[]
): string => {
  const candidate = trace[0]?.traceId ?? "";
  const resolved = isValidTraceId(candidate)
    ? candidate
    : `tr_${randomUUID()}`;
  return redactTelemetryString(resolved, knownSecrets);
};

const addDuration = (timestamp: string, durationMs: number): string => {
  const startMs = Date.parse(timestamp);
  if (Number.isNaN(startMs)) {
    return timestamp;
  }
  return new Date(startMs + durationMs).toISOString();
};

const buildInputSummary = (
  state: InvestigationStateType,
  knownSecrets: readonly string[]
): unknown =>
  redactForTelemetry(
    {
      query: state.query,
      projectId: state.projectId,
      sessionProjectId: state.sessionProjectId,
      timeWindow: state.timeWindow,
      intent: state.intent,
    },
    knownSecrets
  );

const exportableDiagnosis = (
  state: InvestigationStateType
): InvestigationStateType["diagnosis"] =>
  state.guardrailStatus === "passed" ? state.diagnosis : null;

const exportableViolations = (
  state: InvestigationStateType
): readonly string[] =>
  state.guardrailStatus === "passed"
    ? []
    : uniqueViolationCategories(state.guardrailViolations);

const buildOutputSummary = (
  state: InvestigationStateType,
  knownSecrets: readonly string[]
): unknown =>
  redactForTelemetry(
    {
      guardrailStatus: state.guardrailStatus,
      guardrailViolations: exportableViolations(state),
      degraded: state.degraded,
      degradedReason: state.degradedReason,
      diagnosis: exportableDiagnosis(state),
      a2uiPayload: state.a2uiPayload,
    },
    knownSecrets
  );

const buildTraceMetadata = (
  state: InvestigationStateType,
  knownSecrets: readonly string[]
): unknown =>
  redactForTelemetry(
    {
      sessionProjectId: state.sessionProjectId,
      threadId: state.threadId,
      guardrailStatus: state.guardrailStatus,
      stepCount: state.stepCount,
      degraded: state.degraded,
    },
    knownSecrets
  );

const buildSessionId = (
  state: InvestigationStateType,
  knownSecrets: readonly string[]
): string =>
  redactTelemetryString(
    `${state.sessionProjectId}:${state.threadId}`,
    knownSecrets
  );

const buildTags = (
  state: InvestigationStateType,
  knownSecrets: readonly string[]
): readonly string[] =>
  [state.sessionProjectId, state.guardrailStatus].map((tag) =>
    redactTelemetryString(tag, knownSecrets)
  );

const buildTraceCreateEvent = (
  state: InvestigationStateType,
  traceId: string,
  timestamp: string,
  knownSecrets: readonly string[]
): LangfuseIngestionEvent => ({
  id: randomUUID(),
  timestamp,
  type: "trace-create",
  body: {
    id: traceId,
    timestamp,
    name: "foggy.investigation",
    input: buildInputSummary(state, knownSecrets),
    output: buildOutputSummary(state, knownSecrets),
    sessionId: buildSessionId(state, knownSecrets),
    tags: buildTags(state, knownSecrets),
    metadata: buildTraceMetadata(state, knownSecrets),
  },
});

const buildSpanMetadata = (
  event: TraceEvent,
  knownSecrets: readonly string[]
): unknown =>
  redactForTelemetry(
    {
      latencyMs: event.durationMs,
      status: event.status,
      promptTokens: event.promptTokens,
      completionTokens: event.completionTokens,
      retryAttempt: event.retryAttempt,
      projectId: event.projectId,
      threadId: event.threadId,
    },
    knownSecrets
  );

const shouldCategorizeGuardrailStatus = (
  state: InvestigationStateType,
  event: TraceEvent
): boolean =>
  state.guardrailStatus !== "passed" && GUARDRAIL_NODES.has(event.node);

const resolveSpanStatusMessage = (
  event: TraceEvent,
  state: InvestigationStateType,
  knownSecrets: readonly string[]
): string | undefined => {
  if (event.error === undefined) {
    return undefined;
  }

  if (shouldCategorizeGuardrailStatus(state, event)) {
    return redactTelemetryString(
      summarizeViolationCategories(state.guardrailViolations),
      knownSecrets
    );
  }

  return redactTelemetryString(event.error, knownSecrets);
};

const buildSpanBody = (
  event: TraceEvent,
  state: InvestigationStateType,
  traceId: string,
  index: number,
  knownSecrets: readonly string[]
): Readonly<Record<string, unknown>> => {
  const spanName = redactTelemetryString(event.node, knownSecrets);
  const spanId = redactTelemetryString(
    `${traceId}_${index}_${event.node}`,
    knownSecrets
  );
  const baseBody = {
    id: spanId,
    traceId,
    name: spanName,
    startTime: event.timestamp,
    endTime: addDuration(event.timestamp, event.durationMs),
    metadata: buildSpanMetadata(event, knownSecrets),
    level: event.status === "error" ? "ERROR" : "DEFAULT",
  };

  const statusMessage = resolveSpanStatusMessage(event, state, knownSecrets);
  if (statusMessage === undefined) {
    return baseBody;
  }

  return {
    ...baseBody,
    statusMessage,
  };
};

const buildSpanCreateEvent = (
  event: TraceEvent,
  state: InvestigationStateType,
  traceId: string,
  index: number,
  knownSecrets: readonly string[]
): LangfuseIngestionEvent => ({
  id: randomUUID(),
  timestamp: event.timestamp,
  type: "span-create",
  body: buildSpanBody(event, state, traceId, index, knownSecrets),
});

export const buildLangfuseIngestionBatch = (
  state: InvestigationStateType,
  knownSecrets: readonly string[] = []
): readonly LangfuseIngestionEvent[] => {
  const timestamp = new Date().toISOString();
  const knownTrace = filterKnownTraceEvents(state.trace);
  const traceId = resolveTraceId(knownTrace, knownSecrets);
  const traceEvent = buildTraceCreateEvent(
    state,
    traceId,
    timestamp,
    knownSecrets
  );
  const spanEvents = knownTrace.map((event, index) =>
    buildSpanCreateEvent(event, state, traceId, index, knownSecrets)
  );
  return redactForTelemetry(
    [traceEvent, ...spanEvents],
    knownSecrets
  ) as readonly LangfuseIngestionEvent[];
};

const resolveTimeoutMs = (timeoutMs: number | undefined): number =>
  timeoutMs === undefined ? DEFAULT_LANGFUSE_TIMEOUT_MS : timeoutMs;

const resolveFetchImpl = (fetchImpl: typeof fetch | undefined): typeof fetch =>
  fetchImpl ?? globalThis.fetch;

const raceWithIndependentTimeout = async <T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> => {
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error("Langfuse export timed out"));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  }
};

const postIngestionBatch = async (
  fetchImpl: typeof fetch,
  ingestionUrl: string,
  authorization: string,
  timeoutMs: number,
  batch: readonly LangfuseIngestionEvent[]
): Promise<Response> => {
  const fetchPromise = fetchImpl(ingestionUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authorization,
    },
    body: JSON.stringify({ batch }),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  void fetchPromise.catch(() => undefined);
  return raceWithIndependentTimeout(fetchPromise, timeoutMs);
};

export const createLangfuseExporter = (
  options: LangfuseExporterOptions
): TraceExporter => {
  const origin = requireSafeOrigin(options.baseUrl);
  const ingestionUrl = `${origin}/api/public/ingestion`;
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);
  const fetchImpl = resolveFetchImpl(options.fetchImpl);
  const basicToken = encodeBasicAuth(options.publicKey, options.secretKey);
  const authorization = `Basic ${basicToken}`;
  const knownSecrets: readonly string[] = [
    options.secretKey,
    options.publicKey,
    authorization,
    basicToken,
  ];

  return {
    exportRun: async (
      state: InvestigationStateType
    ): Promise<TraceExportResult> => {
      try {
        const batch = buildLangfuseIngestionBatch(state, knownSecrets);
        const response = await postIngestionBatch(
          fetchImpl,
          ingestionUrl,
          authorization,
          timeoutMs,
          batch
        );

        if (!response.ok) {
          return {
            exported: false,
            reason: sanitizeExportReason(
              `Langfuse ingestion failed (HTTP ${response.status})`,
              knownSecrets
            ),
          };
        }

        return { exported: true };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Langfuse export failed";
        return {
          exported: false,
          reason: sanitizeExportReason(message, knownSecrets),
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
