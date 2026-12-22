import { describe, it, expect } from "vitest";
import { buildInvestigationGraph } from "../../src/graph/index.js";
import { createMockLlmClient } from "../../src/llm/index.js";
import { createFixtureTelemetryClient } from "../../src/telemetry/index.js";
import type { InvestigationStateType } from "../../src/types/state.js";

describe("Happy Path Integration", () => {
  it("completes Safari checkout investigation end-to-end", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_happy_path",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Foggle, seeing issues with checkout on Safari",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_happy_path" },
    });

    expect(result.guardrailStatus).toBe("passed");
    expect(result.degraded).toBe(false);
    expect(result.intent.route).toBe("/checkout");
    expect(result.intent.browser).toBe("Safari");
    expect(result.anomalies.length).toBeGreaterThan(0);
    expect(result.diagnosis).not.toBeNull();
    expect(result.a2uiPayload).not.toBeNull();
    expect(result.a2uiPayload?.version).toBe("1.0");
    expect(result.trace.length).toBeGreaterThan(0);
  });

  it("extracts correct intent from natural language query", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_intent",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Why is INP slow on the checkout page for Safari users?",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_intent" },
    });

    expect(result.intent.route).toBe("/checkout");
    expect(result.intent.browser).toBe("Safari");
    expect(result.intent.metrics).toContain("vital");
  });

  it("detects multiple anomalies from fixture data", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_anomalies",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Show errors and slow performance on Safari checkout",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_anomalies" },
    });

    const errorAnomaly = result.anomalies.find((a) => a.metricType === "error");
    const vitalAnomaly = result.anomalies.find((a) => a.metricType === "vital");

    expect(errorAnomaly).toBeDefined();
    expect(errorAnomaly?.description).toContain("SafariPaymentSheetTimeout");

    expect(vitalAnomaly).toBeDefined();
    expect(vitalAnomaly?.description).toContain("INP");
  });

  it("generates valid A2UI card bundle", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_a2ui",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Foggle, seeing issues with checkout on Safari",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_a2ui" },
    });

    expect(result.a2uiPayload).not.toBeNull();
    expect(result.a2uiPayload?.conformanceCard.type).toBe("conformance");
    expect(result.a2uiPayload?.highlightsCard.type).toBe("highlights");
    expect(result.a2uiPayload?.aiHelperCard.type).toBe("ai-helper");
    expect(result.a2uiPayload?.aiHelperCard.funnelSteps).toHaveLength(4);
    expect(result.a2uiPayload?.aiHelperCard.tryAskingPills).toHaveLength(4);
  });

  it("produces structured trace events", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_trace",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Foggle, seeing issues with checkout on Safari",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_trace" },
    });

    expect(result.trace.length).toBeGreaterThan(0);

    for (const event of result.trace) {
      expect(event.traceId).toBeDefined();
      expect(event.threadId).toBe("test_trace");
      expect(event.node).toBeDefined();
      expect(event.durationMs).toBeGreaterThanOrEqual(0);
      expect(event.status).toMatch(/^(success|error|skipped)$/);
      expect(event.timestamp).toBeDefined();
    }

    const nodes = result.trace.map((e) => e.node);
    expect(nodes).toContain("input_guardrail");
    expect(nodes).toContain("plan_investigation");
    expect(nodes).toContain("fetch_telemetry");
    expect(nodes).toContain("detect_anomalies");
    expect(nodes).toContain("format_a2ui_cards");
  });
});
