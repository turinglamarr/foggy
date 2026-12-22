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
  const queryParts: string[] = [state.query];

  if (state.intent.route !== undefined) {
    queryParts.push(state.intent.route);
  }

  if (state.intent.browser !== undefined) {
    queryParts.push(state.intent.browser);
  }

  for (const anomaly of state.anomalies) {
    queryParts.push(anomaly.description);
    if (anomaly.metricType === "error") {
      queryParts.push("error");
    }
    if (anomaly.metricType === "vital") {
      queryParts.push("INP LCP performance vital");
    }
  }

  return queryParts.join(" ");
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
