import type { LlmClient, LlmMessage, LlmResponse, LlmOptions } from "./types.js";

const extractRouteFromQuery = (query: string): string | undefined => {
  const routeMap: Record<string, string> = {
    checkout: "/checkout",
    cart: "/cart",
    product: "/product",
    home: "/home",
    login: "/login",
    signup: "/signup",
  };
  const lowercased = query.toLowerCase();
  for (const [keyword, route] of Object.entries(routeMap)) {
    if (lowercased.includes(keyword)) {
      return route;
    }
  }
  return undefined;
};

const extractBrowserFromQuery = (query: string): string | undefined => {
  const browserMap: Record<string, string> = {
    safari: "Safari",
    chrome: "Chrome",
    firefox: "Firefox",
    edge: "Edge",
    webkit: "Safari",
  };
  const lowercased = query.toLowerCase();
  for (const [key, value] of Object.entries(browserMap)) {
    if (lowercased.includes(key)) {
      return value;
    }
  }
  return undefined;
};

const extractMetricsFromQuery = (
  query: string
): readonly ("error" | "vital" | "route" | "widget")[] => {
  const metrics: ("error" | "vital" | "route" | "widget")[] = [];
  const lowercased = query.toLowerCase();

  if (
    lowercased.includes("error") ||
    lowercased.includes("issue") ||
    lowercased.includes("problem") ||
    lowercased.includes("fail")
  ) {
    metrics.push("error");
  }
  if (
    lowercased.includes("slow") ||
    lowercased.includes("performance") ||
    lowercased.includes("inp") ||
    lowercased.includes("lcp") ||
    lowercased.includes("vital")
  ) {
    metrics.push("vital");
  }
  if (
    lowercased.includes("conversion") ||
    lowercased.includes("funnel") ||
    lowercased.includes("drop")
  ) {
    metrics.push("route");
  }
  if (lowercased.includes("widget") || lowercased.includes("component")) {
    metrics.push("widget");
  }

  return metrics.length > 0 ? metrics : ["error", "vital"];
};

const generateMockIntent = (messages: readonly LlmMessage[]): string => {
  const userMessage = messages.find((m) => m.role === "user");
  const query = userMessage?.content ?? "";

  const intent = {
    route: extractRouteFromQuery(query),
    browser: extractBrowserFromQuery(query),
    metrics: extractMetricsFromQuery(query),
  };

  return JSON.stringify(intent);
};

const generateMockDiagnosis = (messages: readonly LlmMessage[]): string => {
  const userMessage = messages.find((m) => m.role === "user");
  const content = userMessage?.content ?? "";

  const hasSafari = content.toLowerCase().includes("safari");
  const hasCheckout = content.toLowerCase().includes("checkout");
  const hasINP = content.toLowerCase().includes("inp");

  const docIdMatch = content.match(/docId["\s:]+([a-z0-9-]+)/gi);
  const extractedDocIds: readonly string[] = docIdMatch
    ? [...new Set(docIdMatch.map((m) => {
        const match = m.match(/([a-z0-9-]+)$/i);
        return match?.[1] ?? "";
      }).filter((id) => id.length > 0))]
    : [];

  const citations: readonly string[] =
    extractedDocIds.length > 0 ? extractedDocIds : [];

  const diagnosis = {
    summary:
      hasSafari && hasCheckout
        ? "Safari users on the checkout page are experiencing elevated error rates and INP degradation. The SafariPaymentSheetTimeout error indicates WebKit-specific payment sheet handling issues."
        : "Investigation complete. Anomalies detected in the specified metrics.",
    rootCauseHypotheses:
      hasSafari && hasCheckout
        ? [
            "WebKit payment sheet API timeout on iOS Safari",
            "Race condition in checkout form validation on Safari",
            "Safari-specific INP regression from blocking main thread during payment processing",
          ]
        : ["Elevated error rates detected", "Performance degradation observed"],
    citations,
    recommendedPrompt:
      hasINP || hasCheckout
        ? "What specific code changes in the checkout flow could reduce INP on Safari?"
        : "What are the next steps to investigate this issue?",
  };

  return JSON.stringify(diagnosis);
};

const countTokens = (text: string): number => Math.ceil(text.length / 4);

export const createMockLlmClient = (): LlmClient => ({
  complete: async (
    messages: readonly LlmMessage[],
    options?: LlmOptions
  ): Promise<LlmResponse> => {
    const isJsonMode = options?.responseFormat === "json";
    const systemMessage = messages.find((m) => m.role === "system");
    const isIntentExtraction =
      systemMessage?.content.includes("intent") ?? false;

    const content = isIntentExtraction
      ? generateMockIntent(messages)
      : isJsonMode
        ? generateMockDiagnosis(messages)
        : "Mock response for non-JSON mode.";

    const promptText = messages.map((m) => m.content).join(" ");

    return {
      content,
      promptTokens: countTokens(promptText),
      completionTokens: countTokens(content),
    };
  },
});
