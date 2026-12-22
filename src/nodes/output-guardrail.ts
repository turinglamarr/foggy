import type { InvestigationStateType } from "../types/state.js";
import { DiagnosisSchema } from "../types/diagnosis.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { MAX_SYNTHESIS_ATTEMPTS } from "../config.js";

interface ValidationResult {
  readonly passed: boolean;
  readonly violations: readonly string[];
}

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_TOKEN_PATTERN = /Bearer\s+[a-zA-Z0-9._-]+/gi;
const FOGGLE_WRITE_KEY_PATTERN = /fk_[a-zA-Z0-9_-]+/gi;
const CREDIT_CARD_PATTERN = /\b(?:\d{4}[-\s]?){3}\d{4}\b/g;

const containsPii = (text: string): boolean =>
  EMAIL_PATTERN.test(text) ||
  BEARER_TOKEN_PATTERN.test(text) ||
  FOGGLE_WRITE_KEY_PATTERN.test(text) ||
  CREDIT_CARD_PATTERN.test(text);

const validateDiagnosisSchema = (
  state: InvestigationStateType
): string | null => {
  if (state.diagnosis === null) {
    return "Diagnosis is null";
  }

  const result = DiagnosisSchema.safeParse(state.diagnosis);
  if (!result.success) {
    return `Invalid diagnosis schema: ${result.error.message}`;
  }

  return null;
};

const validateCitations = (state: InvestigationStateType): string | null => {
  if (state.diagnosis === null) {
    return null;
  }

  const validDocIds = new Set(state.retrievedDocs.map((d) => d.docId));
  const invalidCitations = state.diagnosis.citations.filter(
    (citation) => !validDocIds.has(citation)
  );

  if (invalidCitations.length > 0) {
    return `Hallucinated citations detected: ${invalidCitations.join(", ")}. Valid docIds: ${[...validDocIds].join(", ")}`;
  }

  return null;
};

const validateNumericGrounding = (
  state: InvestigationStateType
): string | null => {
  if (state.diagnosis === null) {
    return null;
  }

  const summary = state.diagnosis.summary.toLowerCase();

  const percentageMatches = summary.match(/(\d+(?:\.\d+)?)\s*%/g);
  if (percentageMatches === null) {
    return null;
  }

  for (const match of percentageMatches) {
    const value = parseFloat(match.replace("%", ""));

    const hasMatchingAnomaly = state.anomalies.some((a) => {
      const errorRatePercent = (a.currentValue ?? 0) * 100;
      const deltaPercent = Math.abs(a.deltaPercent);
      return (
        Math.abs(errorRatePercent - value) < 1 ||
        Math.abs(deltaPercent - value) < 5
      );
    });

    const hasMatchingRollup = state.rollups.some((r) => {
      const errorRatePercent = (r.errorRate ?? 0) * 100;
      const conversionPercent = (r.conversionRate ?? 0) * 100;
      return (
        Math.abs(errorRatePercent - value) < 1 ||
        Math.abs(conversionPercent - value) < 5
      );
    });

    if (!hasMatchingAnomaly && !hasMatchingRollup && value > 1) {
      return `Ungrounded numeric claim: ${match} not found in anomalies or rollups`;
    }
  }

  return null;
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

  if (containsPii(textToCheck)) {
    return "PII or secrets detected in diagnosis output";
  }

  return null;
};

const runOutputValidation = (
  state: InvestigationStateType
): ValidationResult => {
  const violations: string[] = [];

  const schemaViolation = validateDiagnosisSchema(state);
  if (schemaViolation !== null) {
    violations.push(schemaViolation);
  }

  const citationViolation = validateCitations(state);
  if (citationViolation !== null) {
    violations.push(citationViolation);
  }

  const numericViolation = validateNumericGrounding(state);
  if (numericViolation !== null) {
    violations.push(numericViolation);
  }

  const piiViolation = validateNoPii(state);
  if (piiViolation !== null) {
    violations.push(piiViolation);
  }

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

  return {
    guardrailStatus: "blocked",
    guardrailViolations: result.violations,
    validationFeedback: result.violations.join("\n"),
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

  if (state.synthesisAttempts < MAX_SYNTHESIS_ATTEMPTS) {
    return "synthesize_diagnosis";
  }

  return "format_a2ui_cards";
};
