import { describe, it, expect } from "vitest";
import { buildInvestigationGraph } from "../../src/graph/index.js";
import { createMockLlmClient } from "../../src/llm/index.js";
import { createFixtureTelemetryClient } from "../../src/telemetry/index.js";
import type { InvestigationStateType } from "../../src/types/state.js";

describe("Degraded Fallback Integration", () => {
  it("triggers degraded mode after 3 consecutive 503 errors", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 3 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_degraded",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Foggle, seeing issues with checkout on Safari",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_degraded" },
    });

    expect(result.degraded).toBe(true);
    expect(result.degradedReason).toContain("failed");
  });

  it("produces safe error diagnosis in degraded mode", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 3 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_degraded_diagnosis",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_degraded_diagnosis" },
    });

    expect(result.diagnosis).not.toBeNull();
    expect(result.diagnosis?.summary).toContain("could not complete");
    expect(result.diagnosis?.citations).toHaveLength(0);
    expect(result.diagnosis?.rootCauseHypotheses.length).toBeGreaterThan(0);
  });

  it("generates valid A2UI bundle in degraded mode", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 3 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_degraded_a2ui",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_degraded_a2ui" },
    });

    expect(result.a2uiPayload).not.toBeNull();
    expect(result.a2uiPayload?.version).toBe("1.0");
    expect(result.a2uiPayload?.conformanceCard).toBeDefined();
    expect(result.a2uiPayload?.highlightsCard).toBeDefined();
    expect(result.a2uiPayload?.aiHelperCard).toBeDefined();
  });

  it("routes through degraded_report node", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 3 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_degraded_route",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_degraded_route" },
    });

    const degradedEvent = result.trace.find(
      (e) => e.node === "degraded_report"
    );
    expect(degradedEvent).toBeDefined();
    expect(degradedEvent?.status).toBe("success");
  });

  it("skips synthesize_diagnosis in degraded mode", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 3 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_degraded_skip",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_degraded_skip" },
    });

    const synthesizeEvent = result.trace.find(
      (e) => e.node === "synthesize_diagnosis"
    );
    expect(synthesizeEvent).toBeUndefined();
  });
});
