import { z } from "zod";

export const CitedChunkSchema = z
  .object({
    docId: z.string().min(1).max(128),
    title: z.string().max(256),
    heading: z.string().max(512),
    score: z.number().min(0).max(1),
    excerpt: z.string().max(1024),
  })
  .strict();

export type CitedChunk = z.infer<typeof CitedChunkSchema>;

export const DiagnosisSchema = z
  .object({
    summary: z.string().min(1).max(2000),
    rootCauseHypotheses: z.array(z.string().max(500)).min(1).max(10).readonly(),
    citations: z.array(z.string().max(128)).max(20).readonly(),
    recommendedPrompt: z.string().max(500),
  })
  .strict();

export type Diagnosis = z.infer<typeof DiagnosisSchema>;

export const TraceEventSchema = z
  .object({
    traceId: z.string().min(1).max(64),
    threadId: z.string().max(128),
    projectId: z.string().max(128),
    node: z.string().max(64),
    durationMs: z.number().min(0),
    promptTokens: z.number().min(0),
    completionTokens: z.number().min(0),
    retryAttempt: z.number().min(0).max(10),
    status: z.enum(["success", "error", "skipped"]),
    error: z.string().max(1000).optional(),
    timestamp: z.string().max(64),
  })
  .strict();

export type TraceEvent = z.infer<typeof TraceEventSchema>;

export const GuardrailStatusSchema = z.enum(["pending", "passed", "blocked"]);

export type GuardrailStatus = z.infer<typeof GuardrailStatusSchema>;
