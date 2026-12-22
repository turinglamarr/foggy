import { z } from "zod";

export const TimeWindowSchema = z.object({
  fromDate: z.string(),
  toDate: z.string(),
});

export type TimeWindow = z.infer<typeof TimeWindowSchema>;

export const MetricTypeSchema = z.enum(["error", "vital", "route", "widget"]);

export type MetricType = z.infer<typeof MetricTypeSchema>;

export const RollupRecordSchema = z.object({
  metricType: MetricTypeSchema,
  route: z.string(),
  browser: z.string(),
  timestamp: z.string(),
  count: z.number(),
  p50: z.number().optional(),
  p75: z.number().optional(),
  p95: z.number().optional(),
  errorRate: z.number().optional(),
  errorCode: z.string().optional(),
  conversionRate: z.number().optional(),
});

export type RollupRecord = z.infer<typeof RollupRecordSchema>;

export const AnomalyFindingSchema = z.object({
  id: z.string(),
  metricType: MetricTypeSchema,
  route: z.string(),
  browser: z.string(),
  description: z.string(),
  severity: z.enum(["low", "medium", "high", "critical"]),
  currentValue: z.number(),
  baselineValue: z.number(),
  deltaPercent: z.number(),
  timestamp: z.string(),
});

export type AnomalyFinding = z.infer<typeof AnomalyFindingSchema>;

export const IntentSchema = z.object({
  route: z.string().optional(),
  browser: z.string().optional(),
  metrics: z.array(MetricTypeSchema).readonly(),
});

export type Intent = z.infer<typeof IntentSchema>;
