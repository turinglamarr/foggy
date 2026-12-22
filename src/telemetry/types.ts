import type { TimeWindow, Intent, RollupRecord } from "../types/telemetry.js";

export interface TelemetryClient {
  readonly fetchRollups: (
    projectId: string,
    timeWindow: TimeWindow,
    intent: Intent
  ) => Promise<readonly RollupRecord[]>;
}

export interface TelemetryClientOptions {
  readonly failCount?: number;
}

export class TelemetryFetchError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly isRetryable: boolean
  ) {
    super(message);
    this.name = "TelemetryFetchError";
  }
}
