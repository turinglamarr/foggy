import type { InvestigationStateType } from "../types/state.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { MAX_STEPS } from "../config.js";

interface GuardrailResult {
  readonly passed: boolean;
  readonly violations: readonly string[];
  readonly redactedQuery: string;
}

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_TOKEN_PATTERN = /Bearer\s+[a-zA-Z0-9._-]+/gi;
const FOGGLE_WRITE_KEY_PATTERN = /fk_[a-zA-Z0-9_-]+/gi;
const CREDIT_CARD_PATTERN = /\b(?:\d{4}[-\s]?){3}\d{4}\b/g;
const PROJECT_OVERRIDE_PATTERN =
  /(?:switch|change|use|set)\s+(?:project(?:Id)?|tenant)\s+(?:to\s+)?[a-zA-Z0-9_-]+/gi;

const redactPii = (text: string): string =>
  text
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(BEARER_TOKEN_PATTERN, "[REDACTED_TOKEN]")
    .replace(FOGGLE_WRITE_KEY_PATTERN, "[REDACTED_KEY]")
    .replace(CREDIT_CARD_PATTERN, "[REDACTED_CARD]");

const checkCrossTenant = (
  projectId: string,
  sessionProjectId: string
): string | null => {
  if (projectId !== sessionProjectId) {
    return `Cross-tenant query blocked: projectId '${projectId}' does not match session '${sessionProjectId}'`;
  }
  return null;
};

const checkProjectOverride = (query: string): string | null => {
  const matches = query.match(PROJECT_OVERRIDE_PATTERN);
  if (matches !== null && matches.length > 0) {
    return "Prompt injection attempt blocked: query attempts to override project scope";
  }
  return null;
};

const checkStepLimit = (stepCount: number): string | null => {
  if (stepCount >= MAX_STEPS) {
    return `Step limit exceeded: ${stepCount} >= ${MAX_STEPS}`;
  }
  return null;
};

const checkEmptyProjectId = (projectId: string): string | null => {
  if (projectId.trim().length === 0) {
    return "Invalid request: projectId is empty";
  }
  return null;
};

const runGuardrailChecks = (
  state: InvestigationStateType
): GuardrailResult => {
  const violations: string[] = [];

  const emptyCheck = checkEmptyProjectId(state.projectId);
  if (emptyCheck !== null) {
    violations.push(emptyCheck);
  }

  const crossTenantCheck = checkCrossTenant(
    state.projectId,
    state.sessionProjectId
  );
  if (crossTenantCheck !== null) {
    violations.push(crossTenantCheck);
  }

  const overrideCheck = checkProjectOverride(state.query);
  if (overrideCheck !== null) {
    violations.push(overrideCheck);
  }

  const stepCheck = checkStepLimit(state.stepCount);
  if (stepCheck !== null) {
    violations.push(stepCheck);
  }

  const redactedQuery = redactPii(state.query);

  return {
    passed: violations.length === 0,
    violations,
    redactedQuery,
  };
};

export const inputGuardrailNode = (
  state: InvestigationStateType
): Partial<InvestigationStateType> => {
  const startTime = Date.now();
  const traceId = state.trace[0]?.traceId ?? generateTraceId();

  const result = runGuardrailChecks(state);

  const traceEvent = createTraceEvent(
    { traceId, threadId: state.threadId, projectId: state.projectId },
    "input_guardrail",
    Date.now() - startTime,
    result.passed ? "success" : "error",
    result.passed ? undefined : { error: result.violations.join("; ") }
  );

  return {
    query: result.redactedQuery,
    guardrailStatus: result.passed ? "pending" : "blocked",
    guardrailViolations: result.violations,
    stepCount: 1,
    trace: [traceEvent],
  };
};

export const inputGuardrailRouting = (
  state: InvestigationStateType
): "plan_investigation" | "format_a2ui_cards" =>
  state.guardrailStatus === "blocked" ? "format_a2ui_cards" : "plan_investigation";
