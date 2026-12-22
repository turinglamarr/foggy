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

const stripHostBrackets = (hostname: string): string =>
  hostname.toLowerCase().replace(/^\[|\]$/g, "");

const stripTrailingDots = (hostname: string): string =>
  hostname.replace(/\.+$/g, "");

const normalizeHostname = (hostname: string): string =>
  stripTrailingDots(stripHostBrackets(hostname));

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

const isDangerousIPv4 = (ip: string): boolean =>
  isLoopbackIPv4(ip) ||
  isPrivateIPv4(ip) ||
  isLinkLocalIPv4(ip) ||
  isIMDSIPv4(ip) ||
  ip === "0.0.0.0";

const isLoopbackIPv6 = (ip: string): boolean => {
  const normalized = normalizeHostname(ip);
  return normalized === "::1" || normalized === "0:0:0:0:0:0:0:1";
};

const isPrivateIPv6 = (ip: string): boolean => {
  const normalized = normalizeHostname(ip);
  return normalized.startsWith("fc") || normalized.startsWith("fd");
};

const isLinkLocalIPv6 = (ip: string): boolean => {
  const normalized = normalizeHostname(ip);
  return normalized.startsWith("fe80:");
};

const isZeroAddress = (ip: string): boolean =>
  ip === "0.0.0.0" || ip === "::" || ip === "0:0:0:0:0:0:0:0";

const isIPv4MappedIPv6 = (ip: string): boolean => {
  const normalized = normalizeHostname(ip);
  return normalized.startsWith("::ffff:");
};

const dottedIpv4FromTail = (host: string): string | null => {
  const match = host.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  return match?.[1] ?? null;
};

const hextetsToIpv4 = (high: number, low: number): string =>
  `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;

const parseHextet = (part: string): number | null =>
  part.includes(".") || !/^[0-9a-f]{1,4}$/.test(part)
    ? null
    : parseInt(part, 16);

const expandIpv6Hextets = (host: string): readonly number[] | null => {
  const dotted = dottedIpv4FromTail(host);
  const withoutDotted =
    dotted === null
      ? host
      : host.replace(new RegExp(`${dotted.replace(/\./g, "\\.")}$`), "").replace(/:$/, "");
  const halves = withoutDotted.split("::");
  if (halves.length > 2) {
    return null;
  }

  const left = halves[0] === "" || halves[0] === undefined ? [] : halves[0].split(":");
  const right =
    halves.length === 1 || halves[1] === "" || halves[1] === undefined
      ? []
      : halves[1].split(":");
  const leftValues = left.map(parseHextet);
  const rightValues = right.map(parseHextet);
  if (leftValues.some((v) => v === null) || rightValues.some((v) => v === null)) {
    return null;
  }

  const dottedHextets =
    dotted === null
      ? []
      : dotted.split(".").reduce<readonly number[]>((acc, octet, index) => {
          const value = parseInt(octet, 10);
          const isHighByte = index % 2 === 0;
          const previous = acc[acc.length - 1] ?? 0;
          return isHighByte
            ? [...acc, value << 8]
            : [...acc.slice(0, -1), previous + value];
        }, []);

  const filled = [
    ...leftValues.map((v) => v ?? 0),
    ...dottedHextets,
    ...rightValues.map((v) => v ?? 0),
  ];

  if (halves.length === 1) {
    return filled.length === 8 ? filled : null;
  }

  const missing = 8 - filled.length;
  if (missing < 0) {
    return null;
  }

  return [
    ...leftValues.map((v) => v ?? 0),
    ...Array.from({ length: missing }, () => 0),
    ...dottedHextets,
    ...rightValues.map((v) => v ?? 0),
  ];
};

const ipv4FromLast32Bits = (hextets: readonly number[]): string | null => {
  const high = hextets[6];
  const low = hextets[7];
  if (high === undefined || low === undefined) {
    return null;
  }
  return hextetsToIpv4(high, low);
};

const isIpv4CompatibleIPv6 = (hextets: readonly number[]): boolean =>
  hextets.slice(0, 6).every((part) => part === 0) &&
  !(hextets[6] === 0 && hextets[7] === 1) &&
  !(hextets[6] === 0 && hextets[7] === 0);

const isNat64WellKnown = (hextets: readonly number[]): boolean =>
  hextets[0] === 0x64 &&
  hextets[1] === 0xff9b &&
  hextets[2] === 0 &&
  hextets[3] === 0 &&
  hextets[4] === 0 &&
  hextets[5] === 0;

const isNat64LocalUse = (hextets: readonly number[]): boolean =>
  hextets[0] === 0x64 && hextets[1] === 0xff9b && hextets[2] === 1;

const embedsDangerousIpv4 = (host: string): boolean => {
  const hextets = expandIpv6Hextets(host);
  const dotted = dottedIpv4FromTail(host);
  const dottedDangerous = dotted !== null && isDangerousIPv4(dotted);
  const embedded = hextets === null ? null : ipv4FromLast32Bits(hextets);
  const compatible =
    hextets !== null &&
    embedded !== null &&
    isIpv4CompatibleIPv6(hextets) &&
    isDangerousIPv4(embedded);
  const nat64 =
    hextets !== null &&
    embedded !== null &&
    (isNat64WellKnown(hextets) || isNat64LocalUse(hextets)) &&
    isDangerousIPv4(embedded);

  return hextets === null ? dottedDangerous : compatible || nat64;
};

const isNumericHost = (host: string): boolean => {
  const ipv4Pattern = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
  const ipv6Pattern = /^[a-fA-F0-9:.]+$/;
  return ipv4Pattern.test(host) || (host.includes(":") && ipv6Pattern.test(host));
};

const isDangerousHost = (hostname: string): boolean => {
  const lowerHost = normalizeHostname(hostname);

  if (BLOCKED_HOSTNAMES.includes(lowerHost)) return true;
  if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => lowerHost.endsWith(suffix))) return true;
  if (isDangerousIPv4(lowerHost)) return true;
  if (isLoopbackIPv6(lowerHost)) return true;
  if (isPrivateIPv6(lowerHost)) return true;
  if (isLinkLocalIPv6(lowerHost)) return true;
  if (isZeroAddress(lowerHost)) return true;
  if (isIPv4MappedIPv6(lowerHost)) return true;
  if (embedsDangerousIpv4(lowerHost)) return true;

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

  if (isNumericHost(normalizeHostname(url.hostname)) && isDangerousHost(url.hostname)) {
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
