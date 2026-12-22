/**
 * URL validation for SSRF prevention.
 * Rejects loopback, private, link-local, IMDS, and other dangerous hosts.
 */

const BLOCKED_HOSTNAMES: readonly string[] = [
  "localhost",
  "metadata.google.internal",
];

const BLOCKED_HOSTNAME_SUFFIXES: readonly string[] = [
  ".local",
  ".internal",
];

const isLoopbackIPv4 = (ip: string): boolean =>
  ip === "127.0.0.1" || ip.startsWith("127.");

const isPrivateIPv4 = (ip: string): boolean => {
  const parts = ip.split(".").map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return false;
  const [a, b] = parts;
  if (a === undefined || b === undefined) return false;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
};

const isLinkLocalIPv4 = (ip: string): boolean => ip.startsWith("169.254.");

const isIMDSIPv4 = (ip: string): boolean => ip === "169.254.169.254";

const isLoopbackIPv6 = (ip: string): boolean => {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "::1" || normalized === "0:0:0:0:0:0:0:1";
};

const isPrivateIPv6 = (ip: string): boolean => {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized.startsWith("fc") || normalized.startsWith("fd");
};

const isLinkLocalIPv6 = (ip: string): boolean => {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized.startsWith("fe80:");
};

const isZeroAddress = (ip: string): boolean =>
  ip === "0.0.0.0" || ip === "::" || ip === "0:0:0:0:0:0:0:0";

const isIPv4MappedIPv6 = (ip: string): boolean => {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized.startsWith("::ffff:");
};

const isNumericHost = (host: string): boolean => {
  const ipv4Pattern = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
  const ipv6Pattern = /^\[?[a-fA-F0-9:]+\]?$/;
  return ipv4Pattern.test(host) || ipv6Pattern.test(host);
};

const isDangerousHost = (hostname: string): boolean => {
  const lowerHost = hostname.toLowerCase();

  if (BLOCKED_HOSTNAMES.includes(lowerHost)) return true;
  if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => lowerHost.endsWith(suffix))) return true;
  if (isLoopbackIPv4(lowerHost)) return true;
  if (isPrivateIPv4(lowerHost)) return true;
  if (isLinkLocalIPv4(lowerHost)) return true;
  if (isIMDSIPv4(lowerHost)) return true;
  if (isLoopbackIPv6(lowerHost)) return true;
  if (isPrivateIPv6(lowerHost)) return true;
  if (isLinkLocalIPv6(lowerHost)) return true;
  if (isZeroAddress(lowerHost)) return true;
  if (isIPv4MappedIPv6(lowerHost)) return true;

  return false;
};

export interface UrlValidationResult {
  readonly valid: boolean;
  readonly error?: string;
}

export const validateHttpsUrl = (urlString: string): UrlValidationResult => {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return { valid: false, error: "Invalid URL format" };
  }

  if (url.protocol !== "https:") {
    return { valid: false, error: "URL must use HTTPS protocol" };
  }

  if (url.username !== "" || url.password !== "") {
    return { valid: false, error: "URL must not contain credentials" };
  }

  if (url.search !== "" || url.hash !== "") {
    return { valid: false, error: "URL must not contain query or hash" };
  }

  if (isDangerousHost(url.hostname)) {
    return { valid: false, error: "URL hostname is blocked (loopback, private, or reserved)" };
  }

  if (isNumericHost(url.hostname) && isDangerousHost(url.hostname)) {
    return { valid: false, error: "Numeric IP addresses must not be private or reserved" };
  }

  return { valid: true };
};

export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_TIMEOUT_MS = 30_000;
export const MAX_TELEMETRY_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_LLM_RESPONSE_BYTES = 1 * 1024 * 1024;

export const sanitizeUpstreamError = (
  status: number,
  _rawBody: string
): string => {
  const statusMessages: Readonly<Record<number, string>> = {
    400: "Bad request to upstream service",
    401: "Authentication failed with upstream service",
    403: "Access denied by upstream service",
    404: "Resource not found on upstream service",
    429: "Rate limited by upstream service",
    500: "Upstream service internal error",
    502: "Bad gateway from upstream service",
    503: "Upstream service temporarily unavailable",
    504: "Gateway timeout from upstream service",
  };

  return statusMessages[status] ?? `Upstream service error (HTTP ${status})`;
};
