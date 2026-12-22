import type { LlmClient, LlmMessage, LlmResponse, LlmOptions } from "./types.js";

interface GrokChatResponse {
  readonly choices: readonly {
    readonly message: {
      readonly content: string;
    };
  }[];
  readonly usage: {
    readonly prompt_tokens: number;
    readonly completion_tokens: number;
  };
}

export const createGrokLlmClient = (
  apiKey: string,
  model: string = "grok-3-mini"
): LlmClient => ({
  complete: async (
    messages: readonly LlmMessage[],
    options?: LlmOptions
  ): Promise<LlmResponse> => {
    const response = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        temperature: options?.temperature ?? 0.1,
        max_tokens: options?.maxTokens ?? 2048,
        response_format:
          options?.responseFormat === "json"
            ? { type: "json_object" }
            : undefined,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Grok API error: ${response.status} - ${errorText}`);
    }

    const data = (await response.json()) as GrokChatResponse;
    const firstChoice = data.choices[0];

    if (firstChoice === undefined) {
      throw new Error("Grok API returned no choices");
    }

    return {
      content: firstChoice.message.content,
      promptTokens: data.usage.prompt_tokens,
      completionTokens: data.usage.completion_tokens,
    };
  },
});
