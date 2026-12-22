import { z } from "zod";

export interface LlmMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface LlmResponse {
  readonly content: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
}

export interface LlmClient {
  readonly complete: (
    messages: readonly LlmMessage[],
    options?: LlmOptions
  ) => Promise<LlmResponse>;
}

export interface LlmOptions {
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly responseFormat?: "text" | "json";
}

export const IntentExtractionSchema = z.object({
  route: z.string().optional(),
  browser: z.string().optional(),
  metrics: z.array(z.enum(["error", "vital", "route", "widget"])),
});

export type IntentExtraction = z.infer<typeof IntentExtractionSchema>;

export const DiagnosisGenerationSchema = z.object({
  summary: z.string(),
  rootCauseHypotheses: z.array(z.string()),
  citations: z.array(z.string()),
  recommendedPrompt: z.string(),
});

export type DiagnosisGeneration = z.infer<typeof DiagnosisGenerationSchema>;
