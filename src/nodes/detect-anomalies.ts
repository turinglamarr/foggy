import type { InvestigationStateType } from "../types/state.js";
import type { RollupRecord, AnomalyFinding, MetricType } from "../types/telemetry.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";

interface GroupedRollups {
  readonly key: string;
  readonly records: readonly RollupRecord[];
}

const ERROR_RATE_THRESHOLD = 0.05;
const INP_P75_THRESHOLD = 200;
const LCP_P75_THRESHOLD = 2500;
const CONVERSION_DROP_THRESHOLD = 0.1;

const groupRollups = (
  rollups: readonly RollupRecord[]
): readonly GroupedRollups[] => {
  const groups = new Map<string, RollupRecord[]>();

  for (const record of rollups) {
    const key = `${record.metricType}:${record.route}:${record.browser}`;
    const existing = groups.get(key) ?? [];
    groups.set(key, [...existing, record]);
  }

  return Array.from(groups.entries()).map(([key, records]) => ({
    key,
    records,
  }));
};

const computeBaseline = (
  rollups: readonly RollupRecord[],
  metricType: MetricType,
  route: string,
  baselineBrowser: string
): RollupRecord | null => {
  const baseline = rollups.find(
    (r) =>
      r.metricType === metricType &&
      r.route === route &&
      r.browser === baselineBrowser
  );
  return baseline ?? null;
};

const generateAnomalyId = (
  metricType: string,
  route: string,
  browser: string
): string => `anomaly_${metricType}_${route.replace(/\//g, "_")}_${browser}`;

const detectErrorRateSpike = (
  group: GroupedRollups,
  baseline: RollupRecord | null
): AnomalyFinding | null => {
  const latestRecord = group.records[group.records.length - 1];
  if (latestRecord === undefined) return null;

  const errorRate = latestRecord.errorRate ?? 0;
  const baselineErrorRate = baseline?.errorRate ?? 0.02;

  if (errorRate <= ERROR_RATE_THRESHOLD) return null;

  const deltaPercent =
    baselineErrorRate > 0
      ? ((errorRate - baselineErrorRate) / baselineErrorRate) * 100
      : errorRate * 100;

  return {
    id: generateAnomalyId(
      latestRecord.metricType,
      latestRecord.route,
      latestRecord.browser
    ),
    metricType: "error",
    route: latestRecord.route,
    browser: latestRecord.browser,
    description: `Error rate spike: ${(errorRate * 100).toFixed(1)}% (${latestRecord.errorCode ?? "unknown error"})`,
    severity: errorRate > 0.15 ? "critical" : errorRate > 0.1 ? "high" : "medium",
    currentValue: errorRate,
    baselineValue: baselineErrorRate,
    deltaPercent,
    timestamp: latestRecord.timestamp,
  };
};

const detectVitalRegression = (
  group: GroupedRollups,
  baseline: RollupRecord | null
): AnomalyFinding | null => {
  const latestRecord = group.records[group.records.length - 1];
  if (latestRecord === undefined) return null;

  const p75 = latestRecord.p75 ?? 0;
  const baselineP75 = baseline?.p75 ?? INP_P75_THRESHOLD;

  const isInpRegression = p75 > INP_P75_THRESHOLD && latestRecord.route !== "/home";
  const isLcpRegression = p75 > LCP_P75_THRESHOLD;

  if (!isInpRegression && !isLcpRegression) return null;

  const deltaPercent =
    baselineP75 > 0 ? ((p75 - baselineP75) / baselineP75) * 100 : 0;

  const metricName = p75 > LCP_P75_THRESHOLD ? "LCP" : "INP";
  const threshold = p75 > LCP_P75_THRESHOLD ? LCP_P75_THRESHOLD : INP_P75_THRESHOLD;

  return {
    id: generateAnomalyId(
      latestRecord.metricType,
      latestRecord.route,
      latestRecord.browser
    ),
    metricType: "vital",
    route: latestRecord.route,
    browser: latestRecord.browser,
    description: `${metricName} p75 regression: ${p75}ms exceeds ${threshold}ms threshold`,
    severity: p75 > threshold * 2 ? "high" : "medium",
    currentValue: p75,
    baselineValue: baselineP75,
    deltaPercent,
    timestamp: latestRecord.timestamp,
  };
};

const detectConversionDrop = (
  group: GroupedRollups,
  baseline: RollupRecord | null
): AnomalyFinding | null => {
  const latestRecord = group.records[group.records.length - 1];
  if (latestRecord === undefined) return null;

  const conversionRate = latestRecord.conversionRate ?? 1;
  const baselineConversion = baseline?.conversionRate ?? 0.8;

  const dropPercent = (baselineConversion - conversionRate) / baselineConversion;

  if (dropPercent < CONVERSION_DROP_THRESHOLD) return null;

  return {
    id: generateAnomalyId(
      latestRecord.metricType,
      latestRecord.route,
      latestRecord.browser
    ),
    metricType: "route",
    route: latestRecord.route,
    browser: latestRecord.browser,
    description: `Conversion drop: ${(conversionRate * 100).toFixed(1)}% vs ${(baselineConversion * 100).toFixed(1)}% baseline`,
    severity: dropPercent > 0.2 ? "high" : "medium",
    currentValue: conversionRate,
    baselineValue: baselineConversion,
    deltaPercent: -dropPercent * 100,
    timestamp: latestRecord.timestamp,
  };
};

const detectAnomalies = (
  rollups: readonly RollupRecord[]
): readonly AnomalyFinding[] => {
  const groups = groupRollups(rollups);
  const anomalies: AnomalyFinding[] = [];

  for (const group of groups) {
    const firstRecord = group.records[0];
    if (firstRecord === undefined) continue;

    const { metricType, route } = firstRecord;
    const baseline = computeBaseline(rollups, metricType, route, "Chrome");

    if (metricType === "error") {
      const anomaly = detectErrorRateSpike(group, baseline);
      if (anomaly !== null) {
        anomalies.push(anomaly);
      }
    }

    if (metricType === "vital") {
      const anomaly = detectVitalRegression(group, baseline);
      if (anomaly !== null) {
        anomalies.push(anomaly);
      }
    }

    if (metricType === "route") {
      const anomaly = detectConversionDrop(group, baseline);
      if (anomaly !== null) {
        anomalies.push(anomaly);
      }
    }
  }

  return anomalies;
};

export const detectAnomaliesNode = (
  state: InvestigationStateType
): Partial<InvestigationStateType> => {
  const startTime = Date.now();
  const traceId = state.trace[0]?.traceId ?? generateTraceId();

  const anomalies = detectAnomalies(state.rollups);

  const traceEvent = createTraceEvent(
    { traceId, threadId: state.threadId, projectId: state.projectId },
    "detect_anomalies",
    Date.now() - startTime,
    "success"
  );

  return {
    anomalies,
    stepCount: 1,
    trace: [traceEvent],
  };
};
