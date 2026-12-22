import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { buildInvestigationGraph } from "../../src/graph/index.js";
import { createMockLlmClient } from "../../src/llm/index.js";
import { createFixtureTelemetryClient } from "../../src/telemetry/index.js";
import { MemorySaver } from "@langchain/langgraph";
import type { InvestigationStateType } from "../../src/types/state.js";

describe("Checkpoint Persistence Integration", () => {
  let checkpointer: MemorySaver;

  beforeEach(() => {
    checkpointer = new MemorySaver();
  });

  afterEach(() => {
    checkpointer = new MemorySaver();
  });

  it("persists state across graph invocations with same threadId", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
      checkpointer,
    });

    const threadId = "test_persistence_thread";

    const initialState: Partial<InvestigationStateType> = {
      threadId,
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Foggle, seeing issues with checkout on Safari",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result1 = await graph.invoke(initialState, {
      configurable: { thread_id: threadId },
    });

    expect(result1.a2uiPayload).not.toBeNull();

    const state = await graph.getState({
      configurable: {
        thread_id: threadId,
        session_project_id: "proj_001",
      },
    });

    expect(state.values.threadId).toBe(threadId);
    expect(state.values.projectId).toBe("proj_001");
    expect(state.values.a2uiPayload).not.toBeNull();
  });

  it("maintains separate state for different threadIds", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
      checkpointer,
    });

    const state1: Partial<InvestigationStateType> = {
      threadId: "thread_a",
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Safari checkout issues",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const state2: Partial<InvestigationStateType> = {
      threadId: "thread_b",
      projectId: "proj_002",
      sessionProjectId: "proj_002",
      query: "Home page performance",
      timeWindow: {
        fromDate: "2024-01-14T00:00:00Z",
        toDate: "2024-01-14T23:59:59Z",
      },
    };

    await graph.invoke(state1, { configurable: { thread_id: "thread_a" } });
    await graph.invoke(state2, { configurable: { thread_id: "thread_b" } });

    const retrievedA = await graph.getState({
      configurable: { thread_id: "thread_a", session_project_id: "proj_001" },
    });
    const retrievedB = await graph.getState({
      configurable: { thread_id: "thread_b", session_project_id: "proj_002" },
    });

    expect(retrievedA.values.projectId).toBe("proj_001");
    expect(retrievedB.values.projectId).toBe("proj_002");
    expect(retrievedA.values.query).toContain("Safari");
    expect(retrievedB.values.query).toContain("Home");
  });

  it("stores trace events in checkpoint", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
      checkpointer,
    });

    const threadId = "test_trace_checkpoint";

    const initialState: Partial<InvestigationStateType> = {
      threadId,
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Safari checkout issues",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    await graph.invoke(initialState, {
      configurable: { thread_id: threadId },
    });

    const state = await graph.getState({
      configurable: {
        thread_id: threadId,
        session_project_id: "proj_001",
      },
    });

    expect(state.values.trace.length).toBeGreaterThan(0);
    expect(state.values.trace[0]?.threadId).toBe(threadId);
  });

  it("preserves anomalies in checkpoint", async () => {
    const llmClient = createMockLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
      checkpointer,
    });

    const threadId = "test_anomalies_checkpoint";

    const initialState: Partial<InvestigationStateType> = {
      threadId,
      projectId: "proj_001",
      sessionProjectId: "proj_001",
      query: "Safari checkout issues",
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: threadId },
    });

    const state = await graph.getState({
      configurable: {
        thread_id: threadId,
        session_project_id: "proj_001",
      },
    });

    expect(state.values.anomalies).toEqual(result.anomalies);
  });
});
