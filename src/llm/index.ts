export type { LlmClient, LlmMessage, LlmResponse, LlmOptions } from "./types.js";
export { IntentExtractionSchema, DiagnosisGenerationSchema } from "./types.js";
export type { IntentExtraction, DiagnosisGeneration } from "./types.js";
export { createMockLlmClient } from "./mock-client.js";
export { createGrokLlmClient } from "./grok-client.js";

import { createMockLlmClient } from "./mock-client.js";
import { createGrokLlmClient } from "./grok-client.js";
import type { LlmClient } from "./types.js";

export const createLlmClient = (): LlmClient => {
  const mode = process.env["FOGGY_LLM_MODE"];
  const apiKey = process.env["XAI_API_KEY"];

  const useMock = mode === "mock" || apiKey === undefined || apiKey === "";

  if (useMock) {
    return createMockLlmClient();
  }

  const model = process.env["FOGGY_LLM_MODEL"] ?? "grok-3-mini";
  return createGrokLlmClient(apiKey, model);
};
