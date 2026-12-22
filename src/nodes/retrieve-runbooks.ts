import type { InvestigationStateType } from "../types/state.js";
import type { HybridSearchIndex } from "../rag/hybrid-search.js";
import { createHybridSearchIndex } from "../rag/hybrid-search.js";
import { loadRunbooksFromDirectory } from "../rag/chunker.js";
import { createTraceEvent, generateTraceId } from "../trace/index.js";
import { RAG_TOP_K, RAG_MIN_SCORE, RUNBOOKS_PATH } from "../config.js";

let cachedSearchIndex: HybridSearchIndex | null = null;

const getSearchIndex = (): HybridSearchIndex => {
  if (cachedSearchIndex === null) {
    const chunks = loadRunbooksFromDirectory(RUNBOOKS_PATH);
    cachedSearchIndex = createHybridSearchIndex(chunks);
  }
  return cachedSearchIndex;
};

export const resetSearchIndexCache = (): void => {
  cachedSearchIndex = null;
};

const buildSearchQuery = (state: InvestigationStateType): string => {
  const baseQuery = [state.query];
  const intentParts = [state.intent.route, state.intent.browser].filter(
    (p): p is string => p !== undefined
  );

  const anomalyParts = state.anomalies.flatMap((anomaly) => {
    const metricKeywords: Record<string, string> = {
      error: "error",
      vital: "INP LCP performance vital",
    };
    const keyword = metricKeywords[anomaly.metricType];
    return keyword !== undefined
      ? [anomaly.description, keyword]
      : [anomaly.description];
  });

  return [...baseQuery, ...intentParts, ...anomalyParts].join(" ");
};

export const retrieveRunbooksNode = (
  state: InvestigationStateType
): Partial<InvestigationStateType> => {
  const startTime = Date.now();
  const traceId = state.trace[0]?.traceId ?? generateTraceId();

  const searchIndex = getSearchIndex();
  const searchQuery = buildSearchQuery(state);
  const retrievedDocs = searchIndex.search(searchQuery, RAG_TOP_K, RAG_MIN_SCORE);

  const traceEvent = createTraceEvent(
    { traceId, threadId: state.threadId, projectId: state.projectId },
    "retrieve_runbooks",
    Date.now() - startTime,
    "success"
  );

  return {
    retrievedDocs,
    stepCount: 1,
    trace: [traceEvent],
  };
};
