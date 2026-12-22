import type { InvestigationStateType } from "../types/state.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";

export const degradedReportNode = (
  state: InvestigationStateType
): Partial<InvestigationStateType> => {
  const startTime = Date.now();
  const traceId = state.trace[0]?.traceId ?? generateTraceId();

  const degradedDiagnosis = {
    summary: `Investigation could not complete: ${state.degradedReason ?? "Unknown error"}. Telemetry service was unreachable after multiple retry attempts.`,
    rootCauseHypotheses: [
      "Telemetry service may be experiencing an outage",
      "Network connectivity issues between the investigation agent and telemetry backend",
      "Rate limiting may have been triggered",
    ],
    citations: [],
    recommendedPrompt:
      "Please retry this investigation in a few minutes. If the issue persists, check the status of the Foggle telemetry service.",
  };

  const traceEvent = createTraceEvent(
    { traceId, threadId: state.threadId, projectId: state.projectId },
    "degraded_report",
    Date.now() - startTime,
    "success"
  );

  return {
    diagnosis: degradedDiagnosis,
    guardrailStatus: "passed",
    stepCount: 1,
    trace: [traceEvent],
  };
};
