import type { InvestigationStateType } from "../types/state.js";
import type { TelemetryClient } from "../telemetry/types.js";
import { TelemetryFetchError } from "../telemetry/types.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { MAX_RETRY_ATTEMPTS } from "../config.js";

const NODE_NAME = "fetch_telemetry";

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const createFetchTelemetryNode = (
  telemetryClient: TelemetryClient
): ((state: InvestigationStateType) => Promise<Partial<InvestigationStateType>>) => {
  return async (
    state: InvestigationStateType
  ): Promise<Partial<InvestigationStateType>> => {
    const startTime = Date.now();
    const traceId = state.trace[0]?.traceId ?? generateTraceId();
    const currentRetryCount = state.retryCount[NODE_NAME] ?? 0;

    try {
      const rollups = await telemetryClient.fetchRollups(
        state.projectId,
        state.timeWindow,
        state.intent
      );

      const traceEvent = createTraceEvent(
        { traceId, threadId: state.threadId, projectId: state.projectId },
        NODE_NAME,
        Date.now() - startTime,
        "success",
        { retryAttempt: currentRetryCount }
      );

      return {
        rollups,
        stepCount: 1,
        retryCount: { [NODE_NAME]: 0 },
        trace: [traceEvent],
      };
    } catch (error) {
      const isRetryable =
        error instanceof TelemetryFetchError && error.isRetryable;
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";

      if (isRetryable && currentRetryCount < MAX_RETRY_ATTEMPTS - 1) {
        await delay(Math.pow(2, currentRetryCount) * 1000);

        const traceEvent = createTraceEvent(
          { traceId, threadId: state.threadId, projectId: state.projectId },
          NODE_NAME,
          Date.now() - startTime,
          "error",
          { retryAttempt: currentRetryCount, error: `Retrying: ${errorMessage}` }
        );

        return {
          stepCount: 1,
          retryCount: { [NODE_NAME]: currentRetryCount + 1 },
          trace: [traceEvent],
        };
      }

      const traceEvent = createTraceEvent(
        { traceId, threadId: state.threadId, projectId: state.projectId },
        NODE_NAME,
        Date.now() - startTime,
        "error",
        {
          retryAttempt: currentRetryCount,
          error: `Exhausted retries: ${errorMessage}`,
        }
      );

      return {
        degraded: true,
        degradedReason: `Telemetry fetch failed after ${MAX_RETRY_ATTEMPTS} attempts: ${errorMessage}`,
        stepCount: 1,
        retryCount: { [NODE_NAME]: currentRetryCount + 1 },
        trace: [traceEvent],
      };
    }
  };
};

export const fetchTelemetryRouting = (
  state: InvestigationStateType
): "fetch_telemetry" | "detect_anomalies" | "degraded_report" => {
  const retryCount = state.retryCount["fetch_telemetry"] ?? 0;

  if (state.degraded) {
    return "degraded_report";
  }

  if (retryCount > 0 && retryCount < MAX_RETRY_ATTEMPTS) {
    return "fetch_telemetry";
  }

  return "detect_anomalies";
};
