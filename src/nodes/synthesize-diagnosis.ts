import type { InvestigationStateType } from "../types/state.js";
import type { LlmClient } from "../llm/types.js";
import { DiagnosisGenerationSchema } from "../llm/types.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";

const buildSystemPrompt = (hasRunbooks: boolean): string => {
  const basePrompt = `You are a telemetry diagnosis assistant for Foggle.
Analyze the provided anomalies and generate a grounded diagnosis.

Return a JSON object with:
- summary: A concise summary of the investigation findings (2-3 sentences)
- rootCauseHypotheses: Array of 2-4 possible root causes based on the data
- citations: Array of docIds from the retrieved runbooks that support your analysis
- recommendedPrompt: A follow-up question the user could ask to dig deeper`;

  if (!hasRunbooks) {
    return `${basePrompt}

IMPORTANT: No matching runbooks were found. Set citations to an empty array [].
Focus your diagnosis on the raw anomaly data provided.`;
  }

  return `${basePrompt}

IMPORTANT: Only cite docIds that exist in the provided runbook excerpts.
Never invent or hallucinate docIds. If no runbooks are relevant, use citations: [].`;
};

const buildUserPrompt = (state: InvestigationStateType): string => {
  const querySection = `## User Query\n${state.query}`;

  const intentSection =
    state.intent.route !== undefined || state.intent.browser !== undefined
      ? `## Extracted Intent\nRoute: ${state.intent.route ?? "any"}\nBrowser: ${state.intent.browser ?? "any"}\nMetrics: ${state.intent.metrics.join(", ")}`
      : null;

  const anomalySection =
    state.anomalies.length > 0
      ? `## Detected Anomalies\n${state.anomalies
          .map(
            (a) =>
              `- [${a.severity.toUpperCase()}] ${a.description} (${a.browser} on ${a.route}, delta: ${a.deltaPercent.toFixed(1)}%)`
          )
          .join("\n")}`
      : "## Detected Anomalies\nNo significant anomalies detected.";

  const runbookSection =
    state.retrievedDocs.length > 0
      ? `## Retrieved Runbooks\n${state.retrievedDocs
          .map(
            (d) =>
              `### docId: ${d.docId}\nTitle: ${d.title}\nHeading: ${d.heading}\nExcerpt: ${d.excerpt}`
          )
          .join("\n\n")}`
      : "## Retrieved Runbooks\nNo matching runbooks found. Base your analysis on the anomaly data only.";

  const feedbackSection =
    state.validationFeedback !== null
      ? `## Validation Feedback (MUST FIX)\n${state.validationFeedback}`
      : null;

  const sections: readonly (string | null)[] = [
    querySection,
    intentSection,
    anomalySection,
    runbookSection,
    feedbackSection,
  ];

  return sections.filter((s): s is string => s !== null).join("\n\n");
};

export const createSynthesizeDiagnosisNode = (
  llmClient: LlmClient
): ((state: InvestigationStateType) => Promise<Partial<InvestigationStateType>>) => {
  return async (
    state: InvestigationStateType
  ): Promise<Partial<InvestigationStateType>> => {
    const startTime = Date.now();
    const traceId = state.trace[0]?.traceId ?? generateTraceId();

    try {
      const hasRunbooks = state.retrievedDocs.length > 0;
      const systemPrompt = buildSystemPrompt(hasRunbooks);
      const userPrompt = buildUserPrompt(state);

      const response = await llmClient.complete(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        { responseFormat: "json", temperature: 0.2 }
      );

      const parsed = JSON.parse(response.content) as unknown;
      const validated = DiagnosisGenerationSchema.safeParse(parsed);

      if (!validated.success) {
        const traceEvent = createTraceEvent(
          { traceId, threadId: state.threadId, projectId: state.projectId },
          "synthesize_diagnosis",
          Date.now() - startTime,
          "error",
          {
            promptTokens: response.promptTokens,
            completionTokens: response.completionTokens,
            error: `Invalid diagnosis format: ${validated.error.message}`,
          }
        );

        return {
          diagnosis: null,
          synthesisAttempts: 1,
          stepCount: 1,
          trace: [traceEvent],
        };
      }

      const traceEvent = createTraceEvent(
        { traceId, threadId: state.threadId, projectId: state.projectId },
        "synthesize_diagnosis",
        Date.now() - startTime,
        "success",
        {
          promptTokens: response.promptTokens,
          completionTokens: response.completionTokens,
        }
      );

      return {
        diagnosis: {
          summary: validated.data.summary,
          rootCauseHypotheses: validated.data.rootCauseHypotheses,
          citations: validated.data.citations,
          recommendedPrompt: validated.data.recommendedPrompt,
        },
        synthesisAttempts: 1,
        stepCount: 1,
        trace: [traceEvent],
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";

      const traceEvent = createTraceEvent(
        { traceId, threadId: state.threadId, projectId: state.projectId },
        "synthesize_diagnosis",
        Date.now() - startTime,
        "error",
        { error: errorMessage }
      );

      return {
        diagnosis: null,
        synthesisAttempts: 1,
        stepCount: 1,
        trace: [traceEvent],
      };
    }
  };
};
