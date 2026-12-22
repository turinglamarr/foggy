import { z } from "zod";

export const KpiSchema = z.object({
  label: z.string(),
  value: z.string(),
  trend: z.enum(["up", "down", "flat"]).optional(),
});

export type Kpi = z.infer<typeof KpiSchema>;

export const ConformanceCardSchema = z.object({
  type: z.literal("conformance"),
  status: z.enum(["healthy", "degraded", "error"]),
  kpis: z.array(KpiSchema).max(3),
});

export type ConformanceCard = z.infer<typeof ConformanceCardSchema>;

export const SparklinePointSchema = z.object({
  timestamp: z.string(),
  value: z.number(),
});

export type SparklinePoint = z.infer<typeof SparklinePointSchema>;

export const HighlightRowSchema = z.object({
  id: z.string(),
  label: z.string(),
  severity: z.enum(["low", "medium", "high", "critical"]),
  sparkline: z.array(SparklinePointSchema).optional(),
  deltaPercent: z.number(),
});

export type HighlightRow = z.infer<typeof HighlightRowSchema>;

export const HighlightsCardSchema = z.object({
  type: z.literal("highlights"),
  rows: z.array(HighlightRowSchema).max(3),
});

export type HighlightsCard = z.infer<typeof HighlightsCardSchema>;

export const FunnelStepSchema = z.object({
  label: z.string(),
  value: z.number(),
  percent: z.number(),
});

export type FunnelStep = z.infer<typeof FunnelStepSchema>;

export const CitationRefSchema = z.object({
  docId: z.string(),
  title: z.string(),
});

export type CitationRef = z.infer<typeof CitationRefSchema>;

export const TryAskingPillSchema = z.object({
  id: z.string(),
  text: z.string(),
});

export type TryAskingPill = z.infer<typeof TryAskingPillSchema>;

export const AiHelperCardSchema = z.object({
  type: z.literal("ai-helper"),
  funnelSteps: z.array(FunnelStepSchema).length(4),
  diagnosisSummary: z.string(),
  citations: z.array(CitationRefSchema),
  tryAskingPills: z.array(TryAskingPillSchema).length(4),
  copyPromptBrief: z.string(),
});

export type AiHelperCard = z.infer<typeof AiHelperCardSchema>;

export const FoggleInvestigationCardBundleSchema = z.object({
  version: z.literal("1.0"),
  threadId: z.string(),
  projectId: z.string(),
  timestamp: z.string(),
  conformanceCard: ConformanceCardSchema,
  highlightsCard: HighlightsCardSchema,
  aiHelperCard: AiHelperCardSchema,
});

export type FoggleInvestigationCardBundle = z.infer<
  typeof FoggleInvestigationCardBundleSchema
>;
