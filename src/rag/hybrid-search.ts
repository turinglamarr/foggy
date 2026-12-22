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

const fuseResults = (
  bm25Results: readonly BM25Result[],
  tfidfResults: readonly TfidfResult[]
): readonly FusedResult[] => {
  const rrfScores: Map<number, number> = new Map();

  bm25Results.forEach((result, rank) => {
    const currentScore = rrfScores.get(result.docIndex) ?? 0;
    rrfScores.set(result.docIndex, currentScore + computeRrfScore(rank + 1));
  });

  tfidfResults.forEach((result, rank) => {
    const currentScore = rrfScores.get(result.docIndex) ?? 0;
    rrfScores.set(result.docIndex, currentScore + computeRrfScore(rank + 1));
  });

  const fusedResults: FusedResult[] = Array.from(rrfScores.entries()).map(
    ([docIndex, rrfScore]) => ({
      docIndex,
      rrfScore,
    })
  );

  return fusedResults.sort((a, b) => b.rrfScore - a.rrfScore);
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

      const citedChunks: CitedChunk[] = [];

      for (const result of fusedResults) {
        if (result.rrfScore < minScore) {
          continue;
        }

        const chunk = chunks[result.docIndex];
        if (chunk === undefined) {
          continue;
        }

        citedChunks.push({
          docId: chunk.docId,
          title: chunk.title,
          heading: chunk.heading,
          score: result.rrfScore,
          excerpt: chunk.content.slice(0, 300),
        });

        if (citedChunks.length >= topK) {
          break;
        }
      }

      return citedChunks;
    },
  };
};
