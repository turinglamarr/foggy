import { describe, it, expect } from "vitest";
import { buildInvestigationGraph } from "../../src/graph/index.js";
import { createMockLlmClient } from "../../src/llm/index.js";
import { createFixtureTelemetryClient } from "../../src/telemetry/index.js";
import type { InvestigationStateType } from "../../src/types/state.js";

describe("Retry Recovery Integration", () => {
  it("recovers from 2 transient 503 errors without re-running plan_investigation", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 2 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_retry_recovery",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Foggle, seeing issues with checkout on Safari",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_retry_recovery" },
    });

    expect(result.guardrailStatus).toBe("passed");
    expect(result.degraded).toBe(false);
    expect(result.anomalies.length).toBeGreaterThan(0);
    expect(result.a2uiPayload).not.toBeNull();

    const planNodes = result.trace.filter(
      (e) => e.node === "plan_investigation"
    );
    expect(planNodes).toHaveLength(1);

    const fetchNodes = result.trace.filter((e) => e.node === "fetch_telemetry");
    expect(fetchNodes.length).toBeGreaterThanOrEqual(2);

    const successfulFetch = fetchNodes.find((e) => e.status === "success");
    expect(successfulFetch).toBeDefined();
  });

  it("tracks retry count in state", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 1 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_retry_count",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Foggle, seeing issues with checkout on Safari",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_retry_count" },
    });

    expect(result.degraded).toBe(false);

    const retryEvents = result.trace.filter(
      (e) => e.node === "fetch_telemetry" && e.retryAttempt > 0
    );
    expect(retryEvents.length).toBeGreaterThan(0);
  });

  it("includes retry information in trace events", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient({ failCount: 2 });

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const initialState: Partial<InvestigationStateType> = {
      threadId: "test_retry_trace",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Show checkout errors",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: "test_retry_trace" },
    });

    const fetchEvents = result.trace.filter(
      (e) => e.node === "fetch_telemetry"
    );

    const errorEvents = fetchEvents.filter((e) => e.status === "error");
    expect(errorEvents.length).toBeGreaterThanOrEqual(1);

    for (const event of errorEvents) {
      expect(event.error).toBeDefined();
      expect(event.error).toContain("Retrying");
    }
  });
});
