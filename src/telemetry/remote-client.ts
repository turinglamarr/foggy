import type { TimeWindow, Intent, RollupRecord } from "../types/telemetry.js";
import { RollupRecordSchema } from "../types/telemetry.js";
import type { TelemetryClient } from "./types.js";
import { TelemetryFetchError } from "./types.js";
import { z } from "zod";
import {
  validateHttpsUrl,
  sanitizeUpstreamError,
  DEFAULT_TIMEOUT_MS,
  MAX_TELEMETRY_RESPONSE_BYTES,
} from "../security/index.js";

const RollupsResponseSchema = z.object({
  data: z.array(RollupRecordSchema),
});

export interface RemoteFoggleClientConfig {
  readonly apiUrl: string;
  readonly apiToken: string;
  readonly timeoutMs?: number;
}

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
    throw new TelemetryFetchError(
      `Response exceeds size limit of ${maxBytes} bytes`,
      413,
      false
    );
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
    throw new TelemetryFetchError("Response body is not readable", 500, false);
  }

  const acc = await readChunks(reader, maxBytes, { chunks: [], totalBytes: 0 });
  return combineChunks(acc);
};

export const createRemoteFoggleClient = (
  config: RemoteFoggleClientConfig
): TelemetryClient => {
  const urlValidation = validateHttpsUrl(config.apiUrl);
  if (!urlValidation.valid) {
    throw new Error(`Invalid API URL: ${urlValidation.error}`);
  }

  const timeoutMs = Math.min(config.timeoutMs ?? DEFAULT_TIMEOUT_MS, 30_000);

  return {
    fetchRollups: async (
      projectId: string,
      timeWindow: TimeWindow,
      intent: Intent
    ): Promise<readonly RollupRecord[]> => {
      const params = new URLSearchParams({
        projectId,
        fromDate: timeWindow.fromDate,
        toDate: timeWindow.toDate,
      });

      if (intent.route !== undefined) {
        params.set("route", intent.route);
      }
      if (intent.browser !== undefined) {
        params.set("browser", intent.browser);
      }
      if (intent.metrics.length > 0) {
        params.set("metrics", intent.metrics.join(","));
      }

      const url = `${config.apiUrl}/v1/rollups?${params.toString()}`;

      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.apiToken}`,
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });

      const isRetryable = response.status === 503 || response.status === 429;

      if (!response.ok) {
        const errorMessage = sanitizeUpstreamError(response.status, "");
        throw new TelemetryFetchError(
          errorMessage,
          response.status,
          isRetryable
        );
      }

      const bodyText = await readResponseWithSizeLimit(
        response,
        MAX_TELEMETRY_RESPONSE_BYTES
      );

      let rawData: unknown;
      try {
        rawData = JSON.parse(bodyText);
      } catch {
        throw new TelemetryFetchError(
          "Invalid JSON in response",
          500,
          false
        );
      }

      const parsed = RollupsResponseSchema.safeParse(rawData);

      if (!parsed.success) {
        throw new TelemetryFetchError(
          "Invalid response format",
          500,
          false
        );
      }

      return parsed.data.data;
    },
  };
};
