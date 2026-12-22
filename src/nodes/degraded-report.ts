import type { InvestigationStateType } from "../types/state.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { redactSecrets } from "../security/index.js";

const sanitizeDegradedReason = (reason: string | null): string => {
  if (reason === null) {
    return "Service temporarily unavailable";
  }

  const sanitized = redactSecrets(reason)
    .replace(/https?:\/\/[^\s]+/gi, "[URL]")
    .replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, "[IP]")
    .slice(0, 200);

  return sanitized.length > 0 ? sanitized : "Service temporarily unavailable";
};

export const degradedReportNode = (
  state: InvestigationStateType
): Partial<InvestigationStateType> => {
  const startTime = Date.now();
  const traceId = state.trace[0]?.traceId ?? generateTraceId();

  const safeReason = sanitizeDegradedReason(state.degradedReason);

  const degradedDiagnosis = {
    summary: `Investigation could not complete: ${safeReason}. Telemetry service was unreachable after multiple retry attempts.`,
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
    degradedReason: safeReason,
    guardrailStatus: "passed",
    stepCount: 1,
    trace: [traceEvent],
  };
};
