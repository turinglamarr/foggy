import type { InvestigationStateType } from "../types/state.js";
import { DiagnosisSchema } from "../types/diagnosis.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { MAX_STEPS, MAX_SYNTHESIS_ATTEMPTS } from "../config.js";
import { containsSecret } from "../security/index.js";

interface ValidationResult {
  readonly passed: boolean;
  readonly violations: readonly string[];
}

const validateDiagnosisSchema = (
  state: InvestigationStateType
): string | null => {
  if (state.diagnosis === null) {
    return "Diagnosis is null";
  }

  const result = DiagnosisSchema.safeParse(state.diagnosis);
  return result.success ? null : `Invalid diagnosis schema: ${result.error.message}`;
};

const validateCitations = (state: InvestigationStateType): string | null => {
  if (state.diagnosis === null) {
    return null;
  }

  const validDocIds = new Set(state.retrievedDocs.map((d) => d.docId));
  const citations = state.diagnosis.citations;

  const invalidCitations = citations.filter((c) => !validDocIds.has(c));
  if (invalidCitations.length > 0) {
    return `Hallucinated citations detected: ${invalidCitations.join(", ")}. Valid docIds: ${[...validDocIds].join(", ")}`;
  }

  if (state.retrievedDocs.length > 0 && citations.length === 0) {
    return "Missing citations: retrieved docs are available but no citations provided";
  }

  return null;
};

const extractNumericClaims = (
  text: string
): readonly { value: number; type: "percent" | "ms" | "count" }[] => {
  const claims: { value: number; type: "percent" | "ms" | "count" }[] = [];

  const percentMatches = text.match(/(\d+(?:\.\d+)?)\s*%/g) ?? [];
  const percentValues = percentMatches.map((m) => ({
    value: parseFloat(m.replace("%", "")),
    type: "percent" as const,
  }));

  const msMatches = text.match(/(\d+(?:\.\d+)?)\s*ms\b/gi) ?? [];
  const msValues = msMatches.map((m) => ({
    value: parseFloat(m.replace(/ms/i, "")),
    type: "ms" as const,
  }));

  const sMatches = text.match(/(\d+(?:\.\d+)?)\s*s\b/gi) ?? [];
  const sValues = sMatches
    .filter((m) => !/ms\b/i.test(m))
    .map((m) => ({
      value: parseFloat(m.replace(/s/i, "")) * 1000,
      type: "ms" as const,
    }));

  const kMatches = text.match(/(\d+(?:\.\d+)?)\s*k\b/gi) ?? [];
  const kValues = kMatches.map((m) => ({
    value: parseFloat(m.replace(/k/i, "")) * 1000,
    type: "count" as const,
  }));

  return [...claims, ...percentValues, ...msValues, ...sValues, ...kValues];
};

const isPercentGrounded = (
  value: number,
  state: InvestigationStateType
): boolean => {
  const hasMatchingAnomaly = state.anomalies.some((a) => {
    const errorRatePercent = (a.currentValue ?? 0) * 100;
    const deltaPercent = Math.abs(a.deltaPercent);
    return (
      Math.abs(errorRatePercent - value) <= 1.0 ||
      Math.abs(deltaPercent - value) <= 1.0
    );
  });

  const hasMatchingRollup = state.rollups.some((r) => {
    const errorRatePercent = (r.errorRate ?? 0) * 100;
    const conversionPercent = (r.conversionRate ?? 0) * 100;
    return (
      Math.abs(errorRatePercent - value) <= 1.0 ||
      Math.abs(conversionPercent - value) <= 1.0
    );
  });

  return hasMatchingAnomaly || hasMatchingRollup || value <= 1;
};

const isMsGrounded = (
  value: number,
  state: InvestigationStateType
): boolean => {
  const hasMatchingAnomaly = state.anomalies.some((a) => {
    const currentMs = (a.currentValue ?? 0) * (a.metricType === "vital" ? 1 : 1000);
    const tolerance = currentMs * 0.05;
    return Math.abs(currentMs - value) <= tolerance || Math.abs(currentMs - value) <= 5;
  });

  const hasMatchingRollup = state.rollups.some((r) => {
    const p50 = r.p50 ?? 0;
    const p75 = r.p75 ?? 0;
    const p95 = r.p95 ?? 0;
    const tolerance = Math.max(p50, p75, p95) * 0.05;
    return (
      Math.abs(p50 - value) <= tolerance ||
      Math.abs(p75 - value) <= tolerance ||
      Math.abs(p95 - value) <= tolerance ||
      Math.abs(p50 - value) <= 5 ||
      Math.abs(p75 - value) <= 5 ||
      Math.abs(p95 - value) <= 5
    );
  });

  return hasMatchingAnomaly || hasMatchingRollup;
};

const isCountGrounded = (
  value: number,
  state: InvestigationStateType
): boolean => {
  const hasMatchingRollup = state.rollups.some((r) => {
    const tolerance = r.count * 0.05;
    return Math.abs(r.count - value) <= tolerance || Math.abs(r.count - value) <= 100;
  });

  return hasMatchingRollup;
};

const validateNumericGrounding = (
  state: InvestigationStateType
): string | null => {
  if (state.diagnosis === null) {
    return null;
  }

  const textToCheck = [
    state.diagnosis.summary,
    ...state.diagnosis.rootCauseHypotheses,
    state.diagnosis.recommendedPrompt,
  ].join(" ");

  const claims = extractNumericClaims(textToCheck);

  const ungroundedClaims = claims.filter((claim) => {
    if (claim.type === "percent") {
      return !isPercentGrounded(claim.value, state);
    }
    if (claim.type === "ms") {
      return !isMsGrounded(claim.value, state);
    }
    if (claim.type === "count") {
      return !isCountGrounded(claim.value, state);
    }
    return false;
  });

  return ungroundedClaims.length > 0
    ? `Ungrounded numeric claims: ${ungroundedClaims.map((c) => `${c.value}${c.type === "percent" ? "%" : c.type}`).join(", ")}`
    : null;
};

const validateNoPii = (state: InvestigationStateType): string | null => {
  if (state.diagnosis === null) {
    return null;
  }

  const textToCheck = [
    state.diagnosis.summary,
    ...state.diagnosis.rootCauseHypotheses,
    state.diagnosis.recommendedPrompt,
  ].join(" ");

  return containsSecret(textToCheck) ? "PII or secrets detected in diagnosis output" : null;
};

const runOutputValidation = (
  state: InvestigationStateType
): ValidationResult => {
  const checks: readonly (string | null)[] = [
    validateDiagnosisSchema(state),
    validateCitations(state),
    validateNumericGrounding(state),
    validateNoPii(state),
  ];

  const violations = checks.filter((v): v is string => v !== null);

  return {
    passed: violations.length === 0,
    violations,
  };
};

export const outputGuardrailNode = (
  state: InvestigationStateType
): Partial<InvestigationStateType> => {
  const startTime = Date.now();
  const traceId = state.trace[0]?.traceId ?? generateTraceId();

  const result = runOutputValidation(state);

  const traceEvent = createTraceEvent(
    { traceId, threadId: state.threadId, projectId: state.projectId },
    "output_guardrail",
    Date.now() - startTime,
    result.passed ? "success" : "error",
    result.passed ? undefined : { error: result.violations.join("; ") }
  );

  if (result.passed) {
    return {
      guardrailStatus: "passed",
      guardrailViolations: [],
      validationFeedback: null,
      stepCount: 1,
      trace: [traceEvent],
    };
  }

  const hasExhaustedAttempts = state.synthesisAttempts >= MAX_SYNTHESIS_ATTEMPTS;

  return {
    guardrailStatus: "blocked",
    guardrailViolations: result.violations,
    validationFeedback: result.violations.join("\n"),
    diagnosis: hasExhaustedAttempts ? null : state.diagnosis,
    stepCount: 1,
    trace: [traceEvent],
  };
};

export const outputGuardrailRouting = (
  state: InvestigationStateType
): "synthesize_diagnosis" | "format_a2ui_cards" => {
  if (state.guardrailStatus === "passed") {
    return "format_a2ui_cards";
  }

  if (state.stepCount >= MAX_STEPS) {
    return "format_a2ui_cards";
  }

  return state.synthesisAttempts < MAX_SYNTHESIS_ATTEMPTS
    ? "synthesize_diagnosis"
    : "format_a2ui_cards";
};
