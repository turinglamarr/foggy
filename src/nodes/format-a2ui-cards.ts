import type { InvestigationStateType } from "../types/state.js";
import type {
  FoggleInvestigationCardBundle,
  ConformanceCard,
  HighlightsCard,
  AiHelperCard,
  Kpi,
  HighlightRow,
  FunnelStep,
  TryAskingPill,
} from "../types/a2ui.js";
import { FoggleInvestigationCardBundleSchema } from "../types/a2ui.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";

const determineOverallStatus = (
  state: InvestigationStateType
): "healthy" | "degraded" | "error" => {
  if (state.guardrailStatus === "blocked" && state.guardrailViolations.length > 0) {
    return "error";
  }

  if (state.degraded) {
    return "degraded";
  }

  const hasHighSeverity = state.anomalies.some(
    (a) => a.severity === "critical" || a.severity === "high"
  );

  if (hasHighSeverity) {
    return "error";
  }

  const hasMediumSeverity = state.anomalies.some(
    (a) => a.severity === "medium"
  );

  if (hasMediumSeverity) {
    return "degraded";
  }

  return "healthy";
};

const buildKpis = (state: InvestigationStateType): readonly Kpi[] => {
  const totalVisits = state.rollups.reduce((sum, r) => sum + r.count, 0);
  const vitalRollups = state.rollups.filter((r) => r.metricType === "vital");
  const avgP75 =
    vitalRollups.length > 0
      ? vitalRollups.reduce((sum, r) => sum + (r.p75 ?? 0), 0) / vitalRollups.length
      : 0;
  const avgLoadTime =
    vitalRollups.length > 0
      ? vitalRollups.reduce((sum, r) => sum + (r.p50 ?? 0), 0) / vitalRollups.length
      : 0;

  const smoothVisitsPercent = avgP75 < 200 ? 95 : avgP75 < 400 ? 80 : 65;

  const kpis: readonly Kpi[] = [
    {
      label: "active today",
      value: totalVisits > 1000 ? `${(totalVisits / 1000).toFixed(1)}k` : `${totalVisits}`,
      trend: "flat" as const,
    },
    {
      label: "smooth visits",
      value: `${smoothVisitsPercent}%`,
      trend: avgP75 > 300 ? ("down" as const) : ("flat" as const),
    },
    {
      label: "load time",
      value: `${Math.round(avgLoadTime)}ms`,
      trend: avgLoadTime > 200 ? ("down" as const) : ("flat" as const),
    },
  ];

  return kpis.slice(0, 3);
};

const buildHighlightRows = (
  state: InvestigationStateType
): readonly HighlightRow[] => {
  const sortedAnomalies = [...state.anomalies].sort((a, b) => {
    const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    return severityOrder[a.severity] - severityOrder[b.severity];
  });

  return sortedAnomalies.slice(0, 3).map((anomaly) => ({
    id: anomaly.id,
    label: anomaly.description,
    severity: anomaly.severity,
    deltaPercent: anomaly.deltaPercent,
    sparkline: undefined,
  }));
};

const buildFunnelSteps = (
  state: InvestigationStateType
): readonly FunnelStep[] => {
  const routeRollups = state.rollups.filter((r) => r.metricType === "route");

  if (routeRollups.length === 0) {
    return [
      { label: "Visit", value: 1000, percent: 100 },
      { label: "Browse", value: 800, percent: 80 },
      { label: "Add to Cart", value: 400, percent: 40 },
      { label: "Checkout", value: 200, percent: 20 },
    ];
  }

  const checkoutRollup = routeRollups.find((r) => r.route === "/checkout");
  const conversionRate = checkoutRollup?.conversionRate ?? 0.2;

  const visits = routeRollups.reduce((sum, r) => sum + r.count, 0);

  return [
    { label: "Visit", value: visits, percent: 100 },
    { label: "Browse", value: Math.round(visits * 0.8), percent: 80 },
    { label: "Add to Cart", value: Math.round(visits * 0.4), percent: 40 },
    {
      label: "Checkout",
      value: Math.round(visits * conversionRate),
      percent: Math.round(conversionRate * 100),
    },
  ];
};

const buildTryAskingPills = (
  state: InvestigationStateType
): readonly TryAskingPill[] => {
  const conditionalPills: readonly (TryAskingPill | null)[] = [
    state.intent.browser !== undefined
      ? { id: "pill_browser_comparison", text: `Compare ${state.intent.browser} vs Chrome performance` }
      : null,
    state.anomalies.some((a) => a.metricType === "error")
      ? { id: "pill_error_trends", text: "Show error trends for the past week" }
      : null,
    state.anomalies.some((a) => a.metricType === "vital")
      ? { id: "pill_inp_breakdown", text: "What is causing the INP regression?" }
      : null,
  ];

  const activePills = conditionalPills.filter((p): p is TryAskingPill => p !== null);
  const basePills: readonly TryAskingPill[] = [
    ...activePills,
    { id: "pill_recommendations", text: "What should I fix first?" },
  ];

  const defaultTexts: readonly string[] = [
    "Show me the top issues",
    "Compare to last week",
    "What changed recently?",
    "Show me the full report",
  ];

  const paddingNeeded = Math.max(0, 4 - basePills.length);
  const paddingPills: readonly TryAskingPill[] = defaultTexts
    .slice(0, paddingNeeded)
    .map((text, i) => ({ id: `pill_default_${i}`, text }));

  return [...basePills.slice(0, 4), ...paddingPills].slice(0, 4);
};

const buildErrorCard = (
  state: InvestigationStateType
): FoggleInvestigationCardBundle => ({
  version: "1.0",
  threadId: state.threadId,
  projectId: state.projectId,
  timestamp: new Date().toISOString(),
  conformanceCard: {
    type: "conformance",
    status: "error",
    kpis: [
      { label: "status", value: "error", trend: "down" },
      { label: "details", value: "blocked" },
      { label: "action", value: "review" },
    ],
  },
  highlightsCard: {
    type: "highlights",
    rows: state.guardrailViolations.slice(0, 3).map((v, i) => ({
      id: `error_${i}`,
      label: v,
      severity: "critical" as const,
      deltaPercent: 0,
    })),
  },
  aiHelperCard: {
    type: "ai-helper",
    funnelSteps: [
      { label: "Request", value: 1, percent: 100 },
      { label: "Validate", value: 0, percent: 0 },
      { label: "Process", value: 0, percent: 0 },
      { label: "Complete", value: 0, percent: 0 },
    ],
    diagnosisSummary:
      state.guardrailViolations.length > 0
        ? `Request blocked: ${state.guardrailViolations[0]}`
        : "An error occurred during investigation",
    citations: [],
    tryAskingPills: [
      { id: "pill_retry", text: "Try a different query" },
      { id: "pill_help", text: "What can I ask?" },
      { id: "pill_scope", text: "What data can I access?" },
      { id: "pill_support", text: "Contact support" },
    ],
    copyPromptBrief: "Please rephrase your investigation request.",
  },
});

export const formatA2uiCardsNode = (
  state: InvestigationStateType
): Partial<InvestigationStateType> => {
  const startTime = Date.now();
  const traceId = state.trace[0]?.traceId ?? generateTraceId();

  if (
    state.guardrailStatus === "blocked" &&
    state.diagnosis === null
  ) {
    const errorBundle = buildErrorCard(state);

    const traceEvent = createTraceEvent(
      { traceId, threadId: state.threadId, projectId: state.projectId },
      "format_a2ui_cards",
      Date.now() - startTime,
      "success"
    );

    return {
      a2uiPayload: errorBundle,
      stepCount: 1,
      trace: [traceEvent],
    };
  }

  const conformanceCard: ConformanceCard = {
    type: "conformance",
    status: determineOverallStatus(state),
    kpis: [...buildKpis(state)],
  };

  const highlightsCard: HighlightsCard = {
    type: "highlights",
    rows: [...buildHighlightRows(state)],
  };

  const aiHelperCard: AiHelperCard = {
    type: "ai-helper",
    funnelSteps: [...buildFunnelSteps(state)] as [FunnelStep, FunnelStep, FunnelStep, FunnelStep],
    diagnosisSummary: state.diagnosis?.summary ?? "No diagnosis available",
    citations: state.diagnosis?.citations.map((docId) => {
      const doc = state.retrievedDocs.find((d) => d.docId === docId);
      return {
        docId,
        title: doc?.title ?? docId,
      };
    }) ?? [],
    tryAskingPills: [...buildTryAskingPills(state)] as [TryAskingPill, TryAskingPill, TryAskingPill, TryAskingPill],
    copyPromptBrief:
      state.diagnosis?.recommendedPrompt ?? "What should I investigate next?",
  };

  const bundle: FoggleInvestigationCardBundle = {
    version: "1.0",
    threadId: state.threadId,
    projectId: state.projectId,
    timestamp: new Date().toISOString(),
    conformanceCard,
    highlightsCard,
    aiHelperCard,
  };

  const validation = FoggleInvestigationCardBundleSchema.safeParse(bundle);

  if (!validation.success) {
    const traceEvent = createTraceEvent(
      { traceId, threadId: state.threadId, projectId: state.projectId },
      "format_a2ui_cards",
      Date.now() - startTime,
      "error",
      { error: `Invalid A2UI bundle: ${validation.error.message}` }
    );

    return {
      a2uiPayload: buildErrorCard(state),
      stepCount: 1,
      trace: [traceEvent],
    };
  }

  const traceEvent = createTraceEvent(
    { traceId, threadId: state.threadId, projectId: state.projectId },
    "format_a2ui_cards",
    Date.now() - startTime,
    "success"
  );

  return {
    a2uiPayload: bundle,
    stepCount: 1,
    trace: [traceEvent],
  };
};
