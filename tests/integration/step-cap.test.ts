import { describe, it, expect } from "vitest";
import { inputGuardrailNode } from "../../src/nodes/input-guardrail.js";
import type { InvestigationStateType } from "../../src/types/state.js";
import { MAX_STEPS } from "../../src/config.js";

describe("Step Cap Enforcement", () => {
  const createState = (
    stepCount: number
  ): InvestigationStateType => ({
    threadId: "test_step_cap",
    projectId: "proj_001",
    sessionProjectId: "proj_001",
    ownerProjectId: "proj_001",
    query: "Show checkout errors",
    timeWindow: { fromDate: "2024-01-15", toDate: "2024-01-16" },
    intent: { metrics: [] },
    rollups: [],
    anomalies: [],
    retrievedDocs: [],
    diagnosis: null,
    a2uiPayload: null,
    stepCount,
    retryCount: {},
    synthesisAttempts: 0,
    validationFeedback: null,
    guardrailStatus: "pending",
    guardrailViolations: [],
    degraded: false,
    degradedReason: null,
    trace: [],
  });

  it("allows execution when stepCount is below MAX_STEPS", () => {
    const state = createState(0);
    const result = inputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("pending");
    expect(result.guardrailViolations).toHaveLength(0);
  });

  it("allows execution when stepCount is one below MAX_STEPS", () => {
    const state = createState(MAX_STEPS - 1);
    const result = inputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("pending");
    expect(result.guardrailViolations).toHaveLength(0);
  });

  it("blocks execution when stepCount equals MAX_STEPS", () => {
    const state = createState(MAX_STEPS);
    const result = inputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("blocked");
    expect(result.guardrailViolations?.length).toBeGreaterThan(0);
    expect(result.guardrailViolations?.[0]).toContain("Step limit");
  });

  it("blocks execution when stepCount exceeds MAX_STEPS", () => {
    const state = createState(MAX_STEPS + 5);
    const result = inputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("blocked");
    expect(result.guardrailViolations?.some((v) => v.includes("Step limit"))).toBe(
      true
    );
  });

  it("includes MAX_STEPS value in violation message", () => {
    const state = createState(MAX_STEPS);
    const result = inputGuardrailNode(state);

    expect(result.guardrailViolations?.[0]).toContain(String(MAX_STEPS));
  });

  it("increments stepCount on each node execution", () => {
    const state = createState(5);
    const result = inputGuardrailNode(state);

    expect(result.stepCount).toBe(1);
  });

  it("MAX_STEPS is configured to 8", () => {
    expect(MAX_STEPS).toBe(8);
  });
});
