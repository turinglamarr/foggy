import { describe, it, expect } from "vitest";
import {
  outputGuardrailNode,
  outputGuardrailRouting,
} from "../../src/nodes/output-guardrail.js";
import type { InvestigationStateType } from "../../src/types/state.js";

const createBaseState = (
  overrides: Partial<InvestigationStateType> = {}
): InvestigationStateType => ({
  threadId: "test_thread",
  projectId: "proj_001",
  sessionProjectId: "proj_001",
  ownerProjectId: "proj_001",
  query: "Show me checkout errors",
  timeWindow: { fromDate: "2024-01-01", toDate: "2024-01-02" },
  intent: { metrics: ["error"] },
  rollups: [],
  anomalies: [],
  retrievedDocs: [
    {
      docId: "doc_001",
      title: "Test Doc",
      heading: "Test Heading",
      score: 0.5,
      excerpt: "Test excerpt",
    },
  ],
  diagnosis: {
    summary: "Test diagnosis summary",
    rootCauseHypotheses: ["Hypothesis 1"],
    citations: ["doc_001"],
    recommendedPrompt: "What should I do next?",
  },
  a2uiPayload: null,
  stepCount: 5,
  retryCount: {},
  synthesisAttempts: 1,
  validationFeedback: null,
  guardrailStatus: "pending",
  guardrailViolations: [],
  degraded: false,
  degradedReason: null,
  trace: [],
  ...overrides,
});

describe("outputGuardrailNode", () => {
  it("passes valid diagnosis with matching citations", () => {
    const state = createBaseState();
    const result = outputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("passed");
    expect(result.guardrailViolations).toHaveLength(0);
  });

  it("blocks diagnosis with hallucinated citations", () => {
    const state = createBaseState({
      diagnosis: {
        summary: "Test summary",
        rootCauseHypotheses: ["Hypothesis"],
        citations: ["nonexistent_doc"],
        recommendedPrompt: "Next step",
      },
    });
    const result = outputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("blocked");
    expect(
      result.guardrailViolations?.some((v) => v.includes("Hallucinated"))
    ).toBe(true);
  });

  it("passes diagnosis with empty citations when no docs retrieved", () => {
    const state = createBaseState({
      retrievedDocs: [],
      diagnosis: {
        summary: "No matching runbooks found",
        rootCauseHypotheses: ["Hypothesis based on anomalies"],
        citations: [],
        recommendedPrompt: "Try different query",
      },
    });
    const result = outputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("passed");
  });

  it("blocks diagnosis with PII in summary", () => {
    const state = createBaseState({
      diagnosis: {
        summary: "Error for user john@example.com",
        rootCauseHypotheses: ["Hypothesis"],
        citations: [],
        recommendedPrompt: "Next step",
      },
    });
    const result = outputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("blocked");
    expect(result.guardrailViolations?.some((v) => v.includes("PII"))).toBe(
      true
    );
  });

  it("blocks null diagnosis", () => {
    const state = createBaseState({
      diagnosis: null,
    });
    const result = outputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("blocked");
  });

  it("sets validationFeedback on failure for repair loop", () => {
    const state = createBaseState({
      diagnosis: {
        summary: "Test",
        rootCauseHypotheses: [],
        citations: ["fake_doc"],
        recommendedPrompt: "Next",
      },
    });
    const result = outputGuardrailNode(state);

    expect(result.validationFeedback).not.toBeNull();
    expect(result.validationFeedback).toContain("Hallucinated");
  });

  it("clears validationFeedback on success", () => {
    const state = createBaseState({
      validationFeedback: "Previous feedback",
    });
    const result = outputGuardrailNode(state);

    expect(result.validationFeedback).toBeNull();
  });

  it("adds trace event", () => {
    const state = createBaseState();
    const result = outputGuardrailNode(state);

    expect(result.trace).toHaveLength(1);
    expect(result.trace?.[0]?.node).toBe("output_guardrail");
  });
});

describe("outputGuardrailRouting", () => {
  it("routes to format_a2ui_cards when guardrail passes", () => {
    const state = createBaseState({
      guardrailStatus: "passed",
    });

    expect(outputGuardrailRouting(state)).toBe("format_a2ui_cards");
  });

  it("routes to synthesize_diagnosis for repair when synthesisAttempts < 2", () => {
    const state = createBaseState({
      guardrailStatus: "blocked",
      synthesisAttempts: 1,
    });

    expect(outputGuardrailRouting(state)).toBe("synthesize_diagnosis");
  });

  it("routes to format_a2ui_cards when synthesisAttempts exhausted", () => {
    const state = createBaseState({
      guardrailStatus: "blocked",
      synthesisAttempts: 2,
    });

    expect(outputGuardrailRouting(state)).toBe("format_a2ui_cards");
  });
});
