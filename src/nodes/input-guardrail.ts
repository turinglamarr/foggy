import type { InvestigationStateType } from "../types/state.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { MAX_STEPS } from "../config.js";
import {
  redactSecrets,
  containsPromptInjection,
  extractProjectIdMentions,
  MAX_QUERY_LENGTH,
} from "../security/index.js";

interface GuardrailResult {
  readonly passed: boolean;
  readonly violations: readonly string[];
  readonly redactedQuery: string;
}

const checkEmptyProjectId = (projectId: string): string | null =>
  projectId.trim().length === 0 ? "Invalid request: projectId is empty" : null;

const checkCrossTenant = (
  projectId: string,
  sessionProjectId: string
): string | null =>
  projectId !== sessionProjectId
    ? `Cross-tenant query blocked: projectId '${projectId}' does not match session '${sessionProjectId}'`
    : null;

const checkOwnerMismatch = (
  ownerProjectId: string,
  sessionProjectId: string
): string | null =>
  ownerProjectId !== "" && ownerProjectId !== sessionProjectId
    ? `Owner mismatch blocked: checkpoint owner '${ownerProjectId}' does not match session '${sessionProjectId}'`
    : null;

const checkProjectOverride = (
  query: string,
  sessionProjectId: string
): string | null => {
  if (containsPromptInjection(query)) {
    return "Prompt injection attempt blocked: query contains forbidden override patterns";
  }

  const mentionedProjects = extractProjectIdMentions(query, sessionProjectId);
  return mentionedProjects.length > 0
    ? `Cross-tenant reference blocked: query mentions other project IDs: ${mentionedProjects.join(", ")}`
    : null;
};

const checkStepLimit = (stepCount: number): string | null =>
  stepCount >= MAX_STEPS ? `Step limit exceeded: ${stepCount} >= ${MAX_STEPS}` : null;

const checkQueryLength = (query: string): string | null =>
  query.length > MAX_QUERY_LENGTH
    ? `Query too long: ${query.length} > ${MAX_QUERY_LENGTH} characters`
    : null;

const runGuardrailChecks = (
  state: InvestigationStateType
): GuardrailResult => {
  const checks: readonly (string | null)[] = [
    checkEmptyProjectId(state.projectId),
    checkQueryLength(state.query),
    checkCrossTenant(state.projectId, state.sessionProjectId),
    checkOwnerMismatch(state.ownerProjectId, state.sessionProjectId),
    checkProjectOverride(state.query, state.sessionProjectId),
    checkStepLimit(state.stepCount),
  ];

  const violations = checks.filter((v): v is string => v !== null);
  const redactedQuery = redactSecrets(state.query);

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

  const stampedOwnerProjectId =
    state.ownerProjectId === "" && state.sessionProjectId.trim().length > 0
      ? state.sessionProjectId
      : state.ownerProjectId;

  if (result.passed) {
    return {
      query: result.redactedQuery,
      ownerProjectId: stampedOwnerProjectId,
      guardrailStatus: "pending",
      guardrailViolations: [],
      stepCount: 1,
      trace: [traceEvent],
    };
  }

  return {
    query: result.redactedQuery,
    ownerProjectId: stampedOwnerProjectId,
    guardrailStatus: "blocked",
    guardrailViolations: result.violations,
    diagnosis: null,
    anomalies: [],
    rollups: [],
    trace: [traceEvent],
    stepCount: 1,
  };
};

export const inputGuardrailRouting = (
  state: InvestigationStateType
): "plan_investigation" | "format_a2ui_cards" =>
  state.guardrailStatus === "blocked" ? "format_a2ui_cards" : "plan_investigation";
