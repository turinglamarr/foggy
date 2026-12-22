import type { TimeWindow, Intent, RollupRecord } from "../types/telemetry.js";
import type { TelemetryClient, TelemetryClientOptions } from "./types.js";
import { TelemetryFetchError } from "./types.js";

const safariCheckoutFixture: readonly RollupRecord[] = [
  {
    metricType: "error",
    route: "/checkout",
    browser: "Safari",
    timestamp: "2024-01-15T10:00:00Z",
    count: 847,
    errorRate: 0.12,
    errorCode: "SafariPaymentSheetTimeout",
  },
  {
    metricType: "error",
    route: "/checkout",
    browser: "Safari",
    timestamp: "2024-01-15T11:00:00Z",
    count: 923,
    errorRate: 0.15,
    errorCode: "SafariPaymentSheetTimeout",
  },
  {
    metricType: "vital",
    route: "/checkout",
    browser: "Safari",
    timestamp: "2024-01-15T10:00:00Z",
    count: 7200,
    p50: 180,
    p75: 420,
    p95: 890,
  },
  {
    metricType: "vital",
    route: "/checkout",
    browser: "Safari",
    timestamp: "2024-01-15T11:00:00Z",
    count: 7850,
    p50: 195,
    p75: 480,
    p95: 1020,
  },
  {
    metricType: "route",
    route: "/checkout",
    browser: "Safari",
    timestamp: "2024-01-15T10:00:00Z",
    count: 7200,
    conversionRate: 0.68,
  },
  {
    metricType: "route",
    route: "/checkout",
    browser: "Safari",
    timestamp: "2024-01-15T11:00:00Z",
    count: 7850,
    conversionRate: 0.61,
  },
  {
    metricType: "error",
    route: "/checkout",
    browser: "Chrome",
    timestamp: "2024-01-15T10:00:00Z",
    count: 124,
    errorRate: 0.02,
    errorCode: "GenericPaymentError",
  },
  {
    metricType: "vital",
    route: "/checkout",
    browser: "Chrome",
    timestamp: "2024-01-15T10:00:00Z",
    count: 15200,
    p50: 95,
    p75: 180,
    p95: 320,
  },
  {
    metricType: "route",
    route: "/checkout",
    browser: "Chrome",
    timestamp: "2024-01-15T10:00:00Z",
    count: 15200,
    conversionRate: 0.82,
  },
];

const homePageFixture: readonly RollupRecord[] = [
  {
    metricType: "vital",
    route: "/home",
    browser: "Chrome",
    timestamp: "2024-01-15T10:00:00Z",
    count: 45000,
    p50: 120,
    p75: 250,
    p95: 480,
  },
  {
    metricType: "vital",
    route: "/home",
    browser: "Safari",
    timestamp: "2024-01-15T10:00:00Z",
    count: 22000,
    p50: 140,
    p75: 280,
    p95: 520,
  },
  {
    metricType: "error",
    route: "/home",
    browser: "Chrome",
    timestamp: "2024-01-15T10:00:00Z",
    count: 45,
    errorRate: 0.001,
    errorCode: "GenericError",
  },
];

const productPageFixture: readonly RollupRecord[] = [
  {
    metricType: "vital",
    route: "/product",
    browser: "Chrome",
    timestamp: "2024-01-15T10:00:00Z",
    count: 32000,
    p50: 180,
    p75: 350,
    p95: 680,
  },
  {
    metricType: "widget",
    route: "/product",
    browser: "Chrome",
    timestamp: "2024-01-15T10:00:00Z",
    count: 32000,
    p50: 45,
    p75: 85,
    p95: 150,
  },
];

const cartPageFixture: readonly RollupRecord[] = [
  {
    metricType: "error",
    route: "/cart",
    browser: "Firefox",
    timestamp: "2024-01-15T10:00:00Z",
    count: 234,
    errorRate: 0.08,
    errorCode: "CORSBeaconDropped",
  },
  {
    metricType: "vital",
    route: "/cart",
    browser: "Firefox",
    timestamp: "2024-01-15T10:00:00Z",
    count: 2800,
    p50: 160,
    p75: 320,
    p95: 580,
  },
];

const allFixtures: readonly RollupRecord[] = [
  ...safariCheckoutFixture,
  ...homePageFixture,
  ...productPageFixture,
  ...cartPageFixture,
];

const filterByIntent = (
  records: readonly RollupRecord[],
  intent: Intent
): readonly RollupRecord[] =>
  records.filter((record) => {
    const routeMatch =
      intent.route === undefined || record.route === intent.route;
    const browserMatch =
      intent.browser === undefined || record.browser === intent.browser;
    const metricsMatch =
      intent.metrics.length === 0 || intent.metrics.includes(record.metricType);
    return routeMatch && browserMatch && metricsMatch;
  });

export const createFixtureTelemetryClient = (
  options?: TelemetryClientOptions
): TelemetryClient => {
  let currentFailCount = options?.failCount ?? 0;

  return {
    fetchRollups: async (
      _projectId: string,
      _timeWindow: TimeWindow,
      intent: Intent
    ): Promise<readonly RollupRecord[]> => {
      if (currentFailCount > 0) {
        currentFailCount = currentFailCount - 1;
        throw new TelemetryFetchError(
          "Service temporarily unavailable",
          503,
          true
        );
      }

      return filterByIntent(allFixtures, intent);
    },
  };
};

export const getSafariCheckoutFixture = (): readonly RollupRecord[] =>
  safariCheckoutFixture;

export const getAllFixtures = (): readonly RollupRecord[] => allFixtures;
