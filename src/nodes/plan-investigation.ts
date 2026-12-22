import type { InvestigationStateType } from "../types/state.js";
import type { LlmClient } from "../llm/types.js";
import { IntentExtractionSchema } from "../llm/types.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";

const SYSTEM_PROMPT = `You are an intent extraction assistant for Foggle telemetry investigation.
Extract the user's intent from their natural language query.
Return a JSON object with:
- route: the specific route/page mentioned (e.g., "/checkout", "/home") or omit if not specified
- browser: the specific browser mentioned (e.g., "Safari", "Chrome") or omit if not specified
- metrics: array of metric types to investigate, one or more of: "error", "vital", "route", "widget"

Always include at least one metric type. Default to ["error", "vital"] if unclear.`;

export const createPlanInvestigationNode = (
  llmClient: LlmClient
): ((state: InvestigationStateType) => Promise<Partial<InvestigationStateType>>) => {
  return async (
    state: InvestigationStateType
  ): Promise<Partial<InvestigationStateType>> => {
    const startTime = Date.now();
    const traceId = state.trace[0]?.traceId ?? generateTraceId();

    try {
      const response = await llmClient.complete(
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: state.query },
        ],
        { responseFormat: "json", temperature: 0.1 }
      );

      const parsed = JSON.parse(response.content) as unknown;
      const validated = IntentExtractionSchema.safeParse(parsed);

      if (!validated.success) {
        const traceEvent = createTraceEvent(
          { traceId, threadId: state.threadId, projectId: state.projectId },
          "plan_investigation",
          Date.now() - startTime,
          "error",
          {
            promptTokens: response.promptTokens,
            completionTokens: response.completionTokens,
            error: `Invalid intent format: ${validated.error.message}`,
          }
        );

        return {
          intent: { metrics: ["error", "vital"] },
          stepCount: 1,
          trace: [traceEvent],
        };
      }

      const traceEvent = createTraceEvent(
        { traceId, threadId: state.threadId, projectId: state.projectId },
        "plan_investigation",
        Date.now() - startTime,
        "success",
        {
          promptTokens: response.promptTokens,
          completionTokens: response.completionTokens,
        }
      );

      return {
        intent: {
          route: validated.data.route,
          browser: validated.data.browser,
          metrics: validated.data.metrics,
        },
        stepCount: 1,
        trace: [traceEvent],
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";

      const traceEvent = createTraceEvent(
        { traceId, threadId: state.threadId, projectId: state.projectId },
        "plan_investigation",
        Date.now() - startTime,
        "error",
        { error: errorMessage }
      );

      return {
        intent: { metrics: ["error", "vital"] },
        stepCount: 1,
        trace: [traceEvent],
      };
    }
  };
};
