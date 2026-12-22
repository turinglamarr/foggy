import { z } from "zod";

export const CitedChunkSchema = z.object({
  docId: z.string(),
  title: z.string(),
  heading: z.string(),
  score: z.number(),
  excerpt: z.string(),
});

export type CitedChunk = z.infer<typeof CitedChunkSchema>;

export const DiagnosisSchema = z.object({
  summary: z.string(),
  rootCauseHypotheses: z.array(z.string()).readonly(),
  citations: z.array(z.string()).readonly(),
  recommendedPrompt: z.string(),
});

export type Diagnosis = z.infer<typeof DiagnosisSchema>;

export const TraceEventSchema = z.object({
  traceId: z.string(),
  threadId: z.string(),
  projectId: z.string(),
  node: z.string(),
  durationMs: z.number(),
  promptTokens: z.number(),
  completionTokens: z.number(),
  retryAttempt: z.number(),
  status: z.enum(["success", "error", "skipped"]),
  error: z.string().optional(),
  timestamp: z.string(),
});

export type TraceEvent = z.infer<typeof TraceEventSchema>;

export const GuardrailStatusSchema = z.enum(["pending", "passed", "blocked"]);

export type GuardrailStatus = z.infer<typeof GuardrailStatusSchema>;
