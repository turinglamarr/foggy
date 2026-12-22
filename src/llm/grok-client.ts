import type { LlmClient, LlmMessage, LlmResponse, LlmOptions } from "./types.js";
import {
  DEFAULT_TIMEOUT_MS,
  MAX_LLM_RESPONSE_BYTES,
} from "../security/index.js";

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

const GROK_API_URL = "https://api.x.ai/v1/chat/completions";

interface ChunkAccumulator {
  readonly chunks: readonly Uint8Array[];
  readonly totalBytes: number;
}

const readChunks = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
  acc: ChunkAccumulator
): Promise<ChunkAccumulator> => {
  const { done, value } = await reader.read();
  if (done) return acc;

  const newTotalBytes = acc.totalBytes + value.length;
  if (newTotalBytes > maxBytes) {
    reader.cancel().catch(() => {});
    throw new Error(`Response exceeds size limit of ${maxBytes} bytes`);
  }

  return readChunks(reader, maxBytes, {
    chunks: [...acc.chunks, value],
    totalBytes: newTotalBytes,
  });
};

const combineChunks = (acc: ChunkAccumulator): string => {
  const combined = new Uint8Array(acc.totalBytes);
  acc.chunks.reduce((offset, chunk) => {
    combined.set(chunk, offset);
    return offset + chunk.length;
  }, 0);
  return new TextDecoder().decode(combined);
};

const readResponseWithSizeLimit = async (
  response: Response,
  maxBytes: number
): Promise<string> => {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    throw new Error("Response body is not readable");
  }

  const acc = await readChunks(reader, maxBytes, { chunks: [], totalBytes: 0 });
  return combineChunks(acc);
};

export const createGrokLlmClient = (
  apiKey: string,
  model: string = "grok-3-mini"
): LlmClient => ({
  complete: async (
    messages: readonly LlmMessage[],
    options?: LlmOptions
  ): Promise<LlmResponse> => {
    const response = await fetch(GROK_API_URL, {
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
      redirect: "error",
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Grok API error (HTTP ${response.status})`);
    }

    const bodyText = await readResponseWithSizeLimit(
      response,
      MAX_LLM_RESPONSE_BYTES
    );

    let data: GrokChatResponse;
    try {
      data = JSON.parse(bodyText) as GrokChatResponse;
    } catch {
      throw new Error("Invalid JSON response from Grok API");
    }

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
