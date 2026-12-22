import { describe, it, expect } from "vitest";
import {
  outputGuardrailNode,
  outputGuardrailRouting,
} from "../../src/nodes/output-guardrail.js";
import { buildInvestigationGraph } from "../../src/graph/index.js";
import { createMockLlmClient } from "../../src/llm/index.js";
import { createFixtureTelemetryClient } from "../../src/telemetry/index.js";
import type { InvestigationStateType } from "../../src/types/state.js";

describe("Citation Repair Integration", () => {
  it("triggers repair loop when citations are hallucinated", () => {
    const state: InvestigationStateType = {
      threadId: "test_citation_repair",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      ownerProjectId: "proj_001",
      query: "Safari checkout issues",
      timeWindow: { fromDate: "2024-01-15", toDate: "2024-01-16" },
      intent: { metrics: ["error"] },
      rollups: [],
      anomalies: [],
      retrievedDocs: [
        {
          docId: "real_doc_001",
          title: "Real Doc",
          heading: "Section",
          score: 0.5,
          excerpt: "Real content",
        },
      ],
      diagnosis: {
        summary: "Test diagnosis",
        rootCauseHypotheses: ["Hypothesis"],
        citations: ["hallucinated_doc_999"],
        recommendedPrompt: "Next step",
      },
      a2uiPayload: null,
      stepCount: 3,
      retryCount: {},
      synthesisAttempts: 1,
      validationFeedback: null,
      guardrailStatus: "pending",
      guardrailViolations: [],
      degraded: false,
      degradedReason: null,
      trace: [],
    };

    const result = outputGuardrailNode(state);

    expect(result.guardrailStatus).toBe("blocked");
    expect(result.validationFeedback).toContain("Hallucinated");
    expect(result.validationFeedback).toContain("hallucinated_doc_999");
  });

  it("routes back to synthesize_diagnosis for first repair attempt", () => {
    const state: InvestigationStateType = {
      threadId: "test_repair_route",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      ownerProjectId: "proj_001",
      query: "Test",
      timeWindow: { fromDate: "2024-01-15", toDate: "2024-01-16" },
      intent: { metrics: [] },
      rollups: [],
      anomalies: [],
      retrievedDocs: [],
      diagnosis: null,
      a2uiPayload: null,
      stepCount: 3,
      retryCount: {},
      synthesisAttempts: 1,
      validationFeedback: "Hallucinated citation",
      guardrailStatus: "blocked",
      guardrailViolations: ["Hallucinated citation"],
      degraded: false,
      degradedReason: null,
      trace: [],
    };

    expect(outputGuardrailRouting(state)).toBe("synthesize_diagnosis");
  });

  it("fails closed after max synthesis attempts", () => {
    const state: InvestigationStateType = {
      threadId: "test_fail_closed",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      ownerProjectId: "proj_001",
      query: "Test",
      timeWindow: { fromDate: "2024-01-15", toDate: "2024-01-16" },
      intent: { metrics: [] },
      rollups: [],
      anomalies: [],
      retrievedDocs: [],
      diagnosis: null,
      a2uiPayload: null,
      stepCount: 5,
      retryCount: {},
      synthesisAttempts: 2,
      validationFeedback: "Still invalid",
      guardrailStatus: "blocked",
      guardrailViolations: ["Still invalid"],
      degraded: false,
      degradedReason: null,
      trace: [],
    };

    expect(outputGuardrailRouting(state)).toBe("format_a2ui_cards");
  });

  it("includes valid docIds in feedback for repair", () => {
    const state: InvestigationStateType = {
      threadId: "test_feedback",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      ownerProjectId: "proj_001",
      query: "Test",
      timeWindow: { fromDate: "2024-01-15", toDate: "2024-01-16" },
      intent: { metrics: [] },
      rollups: [],
      anomalies: [],
      retrievedDocs: [
        {
          docId: "valid_doc_001",
          title: "Valid",
          heading: "H",
          score: 0.5,
          excerpt: "E",
        },
        {
          docId: "valid_doc_002",
          title: "Valid 2",
          heading: "H2",
          score: 0.4,
          excerpt: "E2",
        },
      ],
      diagnosis: {
        summary: "Test",
        rootCauseHypotheses: [],
        citations: ["fake_doc"],
        recommendedPrompt: "Test",
      },
      a2uiPayload: null,
      stepCount: 3,
      retryCount: {},
      synthesisAttempts: 1,
      validationFeedback: null,
      guardrailStatus: "pending",
      guardrailViolations: [],
      degraded: false,
      degradedReason: null,
      trace: [],
    };

    const result = outputGuardrailNode(state);

    expect(result.validationFeedback).toContain("valid_doc_001");
    expect(result.validationFeedback).toContain("valid_doc_002");
  });

  it("produces 100% citation precision in happy path", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_citation_precision",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Safari checkout issues",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_citation_precision" },
    });

    expect(result.guardrailStatus).toBe("passed");

    if (result.diagnosis !== null && result.diagnosis.citations.length > 0) {
      const validDocIds = new Set(result.retrievedDocs.map((d) => d.docId));
      const allValid = result.diagnosis.citations.every((c) =>
        validDocIds.has(c)
      );
      expect(allValid).toBe(true);
    }
  });
});
