import { z } from "zod";

export const KpiSchema = z
  .object({
    label: z.string().min(1).max(64),
    value: z.string().max(32),
    trend: z.enum(["up", "down", "flat"]).optional(),
  })
  .strict();

export type Kpi = z.infer<typeof KpiSchema>;

export const ConformanceCardSchema = z
  .object({
    type: z.literal("conformance"),
    status: z.enum(["healthy", "degraded", "error"]),
    kpis: z.array(KpiSchema).max(3),
  })
  .strict();

export type ConformanceCard = z.infer<typeof ConformanceCardSchema>;

export const SparklinePointSchema = z
  .object({
    timestamp: z.string().max(64),
    value: z.number(),
  })
  .strict();

export type SparklinePoint = z.infer<typeof SparklinePointSchema>;

export const HighlightRowSchema = z
  .object({
    id: z.string().min(1).max(128),
    label: z.string().max(256),
    severity: z.enum(["low", "medium", "high", "critical"]),
    sparkline: z.array(SparklinePointSchema).max(100).optional(),
    deltaPercent: z.number(),
  })
  .strict();

export type HighlightRow = z.infer<typeof HighlightRowSchema>;

export const HighlightsCardSchema = z
  .object({
    type: z.literal("highlights"),
    rows: z.array(HighlightRowSchema).max(3),
  })
  .strict();

export type HighlightsCard = z.infer<typeof HighlightsCardSchema>;

export const FunnelStepSchema = z
  .object({
    label: z.string().min(1).max(64),
    value: z.number().min(0),
    percent: z.number().min(0).max(100),
  })
  .strict();

export type FunnelStep = z.infer<typeof FunnelStepSchema>;

export const CitationRefSchema = z
  .object({
    docId: z.string().min(1).max(128),
    title: z.string().max(256),
  })
  .strict();

export type CitationRef = z.infer<typeof CitationRefSchema>;

export const TryAskingPillSchema = z
  .object({
    id: z.string().min(1).max(64),
    text: z.string().min(1).max(128),
  })
  .strict();

export type TryAskingPill = z.infer<typeof TryAskingPillSchema>;

export const AiHelperCardSchema = z
  .object({
    type: z.literal("ai-helper"),
    funnelSteps: z.array(FunnelStepSchema).length(4),
    diagnosisSummary: z.string().max(2000),
    citations: z.array(CitationRefSchema).max(20),
    tryAskingPills: z.array(TryAskingPillSchema).length(4),
    copyPromptBrief: z.string().max(500),
  })
  .strict();

export type AiHelperCard = z.infer<typeof AiHelperCardSchema>;

export const FoggleInvestigationCardBundleSchema = z
  .object({
    version: z.literal("1.0"),
    threadId: z.string().min(1).max(128),
    projectId: z.string().min(1).max(128),
    timestamp: z.string().max(64),
    conformanceCard: ConformanceCardSchema,
    highlightsCard: HighlightsCardSchema,
    aiHelperCard: AiHelperCardSchema,
  })
  .strict();

export type FoggleInvestigationCardBundle = z.infer<
  typeof FoggleInvestigationCardBundleSchema
>;
