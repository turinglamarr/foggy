import type { TimeWindow, Intent, RollupRecord } from "../types/telemetry.js";
import { RollupRecordSchema } from "../types/telemetry.js";
import type { TelemetryClient } from "./types.js";
import { TelemetryFetchError } from "./types.js";
import { z } from "zod";

const RollupsResponseSchema = z.object({
  data: z.array(RollupRecordSchema),
});

export interface RemoteFoggleClientConfig {
  readonly apiUrl: string;
  readonly apiToken: string;
}

export const createRemoteFoggleClient = (
  config: RemoteFoggleClientConfig
): TelemetryClient => ({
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
    });

    const isRetryable = response.status === 503 || response.status === 429;

    if (!response.ok) {
      const errorText = await response.text();
      throw new TelemetryFetchError(
        `Foggle API error: ${response.status} - ${errorText}`,
        response.status,
        isRetryable
      );
    }

    const rawData: unknown = await response.json();
    const parsed = RollupsResponseSchema.safeParse(rawData);

    if (!parsed.success) {
      throw new TelemetryFetchError(
        `Invalid response format: ${parsed.error.message}`,
        500,
        false
      );
    }

    return parsed.data.data;
  },
});
