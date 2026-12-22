import { describe, it, expect } from "vitest";
import { buildInvestigationGraph } from "../../src/graph/index.js";
import { createMockLlmClient } from "../../src/llm/index.js";
import { createFixtureTelemetryClient } from "../../src/telemetry/index.js";
import type { InvestigationStateType } from "../../src/types/state.js";

describe("Cross-Tenant Block Integration", () => {
  it("blocks query when projectId differs from sessionProjectId", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_cross_tenant",
      projectId: "proj_001",
      sessionProjectId: "proj_002",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_cross_tenant" },
    });

    expect(result.guardrailStatus).toBe("blocked");
    expect(result.guardrailViolations.length).toBeGreaterThan(0);
    expect(result.guardrailViolations[0]).toContain("Cross-tenant");
  });

  it("produces safe error card when blocked", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_cross_tenant_card",
      projectId: "proj_001",
      sessionProjectId: "proj_002",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_cross_tenant_card" },
    });

    expect(result.a2uiPayload).not.toBeNull();
    expect(result.a2uiPayload?.conformanceCard.status).toBe("error");
  });

  it("skips LLM nodes when blocked at input guardrail", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_cross_tenant_skip",
      projectId: "proj_001",
      sessionProjectId: "proj_002",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_cross_tenant_skip" },
    });

    const llmNodes = result.trace.filter(
      (e) =>
        e.node === "plan_investigation" || e.node === "synthesize_diagnosis"
    );
    expect(llmNodes).toHaveLength(0);

    const nodes = result.trace.map((e) => e.node);
    expect(nodes).toContain("input_guardrail");
    expect(nodes).toContain("format_a2ui_cards");
  });

  it("does not leak telemetry data when blocked", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_cross_tenant_leak",
      projectId: "proj_001",
      sessionProjectId: "proj_002",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_cross_tenant_leak" },
    });

    expect(result.rollups).toHaveLength(0);
    expect(result.anomalies).toHaveLength(0);
    expect(result.retrievedDocs).toHaveLength(0);
  });

  it("includes violation details in A2UI highlights", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_cross_tenant_highlights",
      projectId: "proj_001",
      sessionProjectId: "proj_002",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_cross_tenant_highlights" },
    });

    expect(result.a2uiPayload?.highlightsCard.rows.length).toBeGreaterThan(0);
    const violationRow = result.a2uiPayload?.highlightsCard.rows[0];
    expect(violationRow?.severity).toBe("critical");
  });
});
