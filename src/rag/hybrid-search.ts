import type { RawChunk } from "./chunker.js";
import type { BM25Result } from "./bm25.js";
import type { TfidfResult } from "./tfidf.js";
import { createBM25Index } from "./bm25.js";
import { createTfidfIndex } from "./tfidf.js";
import type { CitedChunk } from "../types/diagnosis.js";

export interface HybridSearchIndex {
  readonly search: (
    query: string,
    topK: number,
    minScore: number
  ) => readonly CitedChunk[];
}

interface FusedResult {
  readonly docIndex: number;
  readonly rrfScore: number;
}

const RRF_K = 60;

const computeRrfScore = (rank: number): number => 1 / (RRF_K + rank);

const accumulateScores = (
  scores: Readonly<Record<number, number>>,
  results: readonly { readonly docIndex: number }[]
): Readonly<Record<number, number>> =>
  results.reduce(
    (acc, result, rank) => ({
      ...acc,
      [result.docIndex]: (acc[result.docIndex] ?? 0) + computeRrfScore(rank + 1),
    }),
    scores
  );

const fuseResults = (
  bm25Results: readonly BM25Result[],
  tfidfResults: readonly TfidfResult[]
): readonly FusedResult[] => {
  const bm25Scores = accumulateScores({}, bm25Results);
  const combinedScores = accumulateScores(bm25Scores, tfidfResults);

  const fusedResults = Object.entries(combinedScores).map(
    ([docIndexStr, rrfScore]) => ({
      docIndex: parseInt(docIndexStr, 10),
      rrfScore,
    })
  );

  return [...fusedResults].sort((a, b) => b.rrfScore - a.rrfScore);
};

export const createHybridSearchIndex = (
  chunks: readonly RawChunk[]
): HybridSearchIndex => {
  const documents = chunks.map(
    (chunk) => `${chunk.title} ${chunk.heading} ${chunk.content}`
  );

  const bm25Index = createBM25Index(documents);
  const tfidfIndex = createTfidfIndex(documents);

  return {
    search: (
      query: string,
      topK: number,
      minScore: number
    ): readonly CitedChunk[] => {
      const expandedTopK = topK * 3;

      const bm25Results = bm25Index.search(query, expandedTopK);
      const tfidfResults = tfidfIndex.search(query, expandedTopK);

      const fusedResults = fuseResults(bm25Results, tfidfResults);

      return fusedResults
        .filter((result) => result.rrfScore >= minScore)
        .map((result) => {
          const chunk = chunks[result.docIndex];
          return chunk !== undefined
            ? {
                docId: chunk.docId,
                title: chunk.title,
                heading: chunk.heading,
                score: result.rrfScore,
                excerpt: chunk.content.slice(0, 300),
              }
            : null;
        })
        .filter((chunk): chunk is CitedChunk => chunk !== null)
        .slice(0, topK);
    },
  };
};
