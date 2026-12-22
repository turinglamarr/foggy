import { describe, it, expect } from "vitest";
import { detectAnomaliesNode } from "../../src/nodes/detect-anomalies.js";
import type { InvestigationStateType } from "../../src/types/state.js";
import type { RollupRecord } from "../../src/types/telemetry.js";

const createBaseState = (
  rollups: readonly RollupRecord[]
): InvestigationStateType => ({
  threadId: "test_thread",
  projectId: "proj_001",
  sessionProjectId: "proj_001",
  ownerProjectId: "proj_001",
  query: "Test query",
  timeWindow: { fromDate: "2024-01-01", toDate: "2024-01-02" },
  intent: { metrics: ["error", "vital"] },
  rollups,
  anomalies: [],
  retrievedDocs: [],
  diagnosis: null,
  a2uiPayload: null,
  stepCount: 2,
  retryCount: {},
  synthesisAttempts: 0,
  validationFeedback: null,
  guardrailStatus: "pending",
  guardrailViolations: [],
  degraded: false,
  degradedReason: null,
  trace: [],
});

describe("detectAnomaliesNode", () => {
  it("detects error rate spike above threshold", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "error",
        route: "/checkout",
        browser: "Safari",
        timestamp: "2024-01-15T10:00:00Z",
        count: 100,
        errorRate: 0.12,
        errorCode: "PaymentError",
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    expect(result.anomalies?.length).toBeGreaterThan(0);
    expect(result.anomalies?.[0]?.metricType).toBe("error");
    expect(result.anomalies?.[0]?.description).toContain("Error rate spike");
  });

  it("does not flag error rate below threshold", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "error",
        route: "/checkout",
        browser: "Chrome",
        timestamp: "2024-01-15T10:00:00Z",
        count: 100,
        errorRate: 0.02,
        errorCode: "MinorError",
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    const errorAnomalies = result.anomalies?.filter(
      (a) => a.metricType === "error"
    );
    expect(errorAnomalies).toHaveLength(0);
  });

  it("detects INP p75 regression above 200ms threshold", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "vital",
        route: "/checkout",
        browser: "Safari",
        timestamp: "2024-01-15T10:00:00Z",
        count: 1000,
        p50: 150,
        p75: 350,
        p95: 800,
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    const vitalAnomalies = result.anomalies?.filter(
      (a) => a.metricType === "vital"
    );
    expect(vitalAnomalies?.length).toBeGreaterThan(0);
    expect(vitalAnomalies?.[0]?.description).toContain("INP");
  });

  it("compares against Chrome baseline when available", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "vital",
        route: "/checkout",
        browser: "Chrome",
        timestamp: "2024-01-15T10:00:00Z",
        count: 5000,
        p50: 80,
        p75: 150,
        p95: 280,
      },
      {
        metricType: "vital",
        route: "/checkout",
        browser: "Safari",
        timestamp: "2024-01-15T10:00:00Z",
        count: 2000,
        p50: 180,
        p75: 420,
        p95: 900,
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    const safariAnomaly = result.anomalies?.find(
      (a) => a.browser === "Safari" && a.metricType === "vital"
    );
    expect(safariAnomaly).toBeDefined();
    expect(safariAnomaly?.baselineValue).toBe(150);
  });

  it("detects conversion rate drop", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "route",
        route: "/checkout",
        browser: "Chrome",
        timestamp: "2024-01-15T10:00:00Z",
        count: 10000,
        conversionRate: 0.82,
      },
      {
        metricType: "route",
        route: "/checkout",
        browser: "Safari",
        timestamp: "2024-01-15T10:00:00Z",
        count: 5000,
        conversionRate: 0.65,
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    const conversionAnomaly = result.anomalies?.find(
      (a) => a.metricType === "route" && a.browser === "Safari"
    );
    expect(conversionAnomaly).toBeDefined();
    expect(conversionAnomaly?.description).toContain("Conversion drop");
  });

  it("assigns correct severity based on magnitude", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "error",
        route: "/checkout",
        browser: "Safari",
        timestamp: "2024-01-15T10:00:00Z",
        count: 100,
        errorRate: 0.20,
        errorCode: "CriticalError",
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    expect(result.anomalies?.[0]?.severity).toBe("critical");
  });

  it("returns empty anomalies for healthy data", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "vital",
        route: "/home",
        browser: "Chrome",
        timestamp: "2024-01-15T10:00:00Z",
        count: 10000,
        p50: 80,
        p75: 140,
        p95: 250,
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    expect(result.anomalies).toHaveLength(0);
  });

  it("computes delta percent correctly", () => {
    const rollups: readonly RollupRecord[] = [
      {
        metricType: "error",
        route: "/checkout",
        browser: "Chrome",
        timestamp: "2024-01-15T10:00:00Z",
        count: 100,
        errorRate: 0.02,
      },
      {
        metricType: "error",
        route: "/checkout",
        browser: "Safari",
        timestamp: "2024-01-15T10:00:00Z",
        count: 100,
        errorRate: 0.10,
        errorCode: "SafariError",
      },
    ];

    const state = createBaseState(rollups);
    const result = detectAnomaliesNode(state);

    const safariAnomaly = result.anomalies?.find(
      (a) => a.browser === "Safari"
    );
    expect(safariAnomaly).toBeDefined();
    expect(safariAnomaly?.deltaPercent).toBeGreaterThan(0);
  });

  it("adds trace event", () => {
    const state = createBaseState([]);
    const result = detectAnomaliesNode(state);

    expect(result.trace).toHaveLength(1);
    expect(result.trace?.[0]?.node).toBe("detect_anomalies");
  });
});
