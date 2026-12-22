import type { InvestigationStateType } from "../types/state.js";
import type { TelemetryClient } from "../telemetry/types.js";
import { TelemetryFetchError } from "../telemetry/types.js";
import type { RollupRecord } from "../types/telemetry.js";
import type { TraceEvent } from "../types/diagnosis.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { MAX_STEPS, MAX_RETRY_ATTEMPTS, MAX_TELEMETRY_RETRIES } from "../config.js";
import { redactSecrets } from "../security/index.js";

const NODE_NAME = "fetch_telemetry";

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

interface FetchAttemptResult {
  readonly rollups: readonly RollupRecord[] | null;
  readonly degraded: boolean;
  readonly degradedReason: string | null;
  readonly retriesUsed: number;
  readonly traces: readonly TraceEvent[];
}

const isRetryableError = (error: unknown): boolean =>
  error instanceof TelemetryFetchError && error.isRetryable;

const errorMessageOf = (error: unknown): string =>
  redactSecrets(error instanceof Error ? error.message : "Unknown error").slice(0, 200);

const fetchWithRetries = async (
  telemetryClient: TelemetryClient,
  state: InvestigationStateType,
  attempt: number,
  traces: readonly TraceEvent[],
  startTime: number,
  traceId: string
): Promise<FetchAttemptResult> => {
  try {
    const rollups = await telemetryClient.fetchRollups(
      state.projectId,
      state.timeWindow,
      state.intent
    );

    const successTrace = createTraceEvent(
      { traceId, threadId: state.threadId, projectId: state.projectId },
      NODE_NAME,
      Date.now() - startTime,
      "success",
      { retryAttempt: attempt }
    );

    return {
      rollups,
      degraded: false,
      degradedReason: null,
      retriesUsed: attempt,
      traces: [...traces, successTrace],
    };
  } catch (error) {
    const errorMessage = errorMessageOf(error);
    const canRetry =
      isRetryableError(error) && attempt < MAX_TELEMETRY_RETRIES;

    if (canRetry) {
      await delay(Math.pow(2, attempt) * 1000);

      const retryTrace = createTraceEvent(
        { traceId, threadId: state.threadId, projectId: state.projectId },
        NODE_NAME,
        Date.now() - startTime,
        "error",
        { retryAttempt: attempt, error: `Retrying: ${errorMessage}` }
      );

      return fetchWithRetries(
        telemetryClient,
        state,
        attempt + 1,
        [...traces, retryTrace],
        startTime,
        traceId
      );
    }

    const exhaustedTrace = createTraceEvent(
      { traceId, threadId: state.threadId, projectId: state.projectId },
      NODE_NAME,
      Date.now() - startTime,
      "error",
      {
        retryAttempt: attempt,
        error: `Exhausted retries: ${errorMessage}`,
      }
    );

    return {
      rollups: null,
      degraded: true,
      degradedReason: `Telemetry fetch failed after ${MAX_RETRY_ATTEMPTS} attempts: ${errorMessage}`,
      retriesUsed: attempt,
      traces: [...traces, exhaustedTrace],
    };
  }
};

export const createFetchTelemetryNode = (
  telemetryClient: TelemetryClient
): ((state: InvestigationStateType) => Promise<Partial<InvestigationStateType>>) => {
  return async (
    state: InvestigationStateType
  ): Promise<Partial<InvestigationStateType>> => {
    const startTime = Date.now();
    const traceId = state.trace[0]?.traceId ?? generateTraceId();

    const result = await fetchWithRetries(
      telemetryClient,
      state,
      0,
      [],
      startTime,
      traceId
    );

    if (result.degraded) {
      return {
        degraded: true,
        degradedReason: result.degradedReason,
        stepCount: 1,
        retryCount: { [NODE_NAME]: result.retriesUsed },
        trace: result.traces,
      };
    }

    return {
      rollups: result.rollups ?? [],
      stepCount: 1,
      retryCount: { [NODE_NAME]: result.retriesUsed },
      trace: result.traces,
    };
  };
};

export const fetchTelemetryRouting = (
  state: InvestigationStateType
): "detect_anomalies" | "degraded_report" => {
  if (state.stepCount >= MAX_STEPS) {
    return "degraded_report";
  }

  return state.degraded ? "degraded_report" : "detect_anomalies";
};
