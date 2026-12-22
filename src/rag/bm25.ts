import { MAX_QUERY_LENGTH, MAX_QUERY_TOKENS } from "../security/index.js";

export interface BM25Index {
  readonly search: (query: string, topK: number) => readonly BM25Result[];
}

export interface BM25Result {
  readonly docIndex: number;
  readonly score: number;
}

interface DocumentStats {
  readonly termFrequencies: Map<string, number>;
  readonly length: number;
}

const tokenize = (text: string): readonly string[] =>
  text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1);

const computeTermFrequencies = (tokens: readonly string[]): Map<string, number> => {
  const frequencies = new Map<string, number>();

  tokens.forEach((token) => {
    const current = frequencies.get(token) ?? 0;
    frequencies.set(token, current + 1);
  });

  return frequencies;
};

const computeIdf = (
  term: string,
  documentFrequencies: Map<string, number>,
  totalDocs: number
): number => {
  const docFreq = documentFrequencies.get(term) ?? 0;
  return Math.log((totalDocs - docFreq + 0.5) / (docFreq + 0.5) + 1);
};

const computeBm25Score = (
  queryTerms: readonly string[],
  docStats: DocumentStats,
  documentFrequencies: Map<string, number>,
  totalDocs: number,
  avgDocLength: number,
  k1: number,
  b: number
): number =>
  queryTerms.reduce((score, term) => {
    const tf = docStats.termFrequencies.get(term) ?? 0;
    if (tf === 0) return score;

    const idf = computeIdf(term, documentFrequencies, totalDocs);
    const tfNormalized =
      (tf * (k1 + 1)) /
      (tf + k1 * (1 - b + b * (docStats.length / avgDocLength)));

    return score + idf * tfNormalized;
  }, 0);

export const createBM25Index = (
  documents: readonly string[],
  k1: number = 1.5,
  b: number = 0.75
): BM25Index => {
  const documentStats: readonly DocumentStats[] = documents.map((doc) => {
    const tokens = tokenize(doc);
    const termFrequencies = computeTermFrequencies(tokens);

    return {
      termFrequencies,
      length: tokens.length,
    };
  });

  const documentFrequencies = new Map<string, number>();

  documentStats.forEach((stats) => {
    const uniqueTerms = [...stats.termFrequencies.keys()];
    uniqueTerms.forEach((term) => {
      const current = documentFrequencies.get(term) ?? 0;
      documentFrequencies.set(term, current + 1);
    });
  });

  const totalDocs = documents.length;
  const avgDocLength =
    totalDocs > 0
      ? documentStats.reduce((sum, s) => sum + s.length, 0) / totalDocs
      : 0;

  return {
    search: (query: string, topK: number): readonly BM25Result[] => {
      const cappedQuery = query.slice(0, MAX_QUERY_LENGTH);
      const allQueryTerms = tokenize(cappedQuery);
      const queryTerms = allQueryTerms.slice(0, MAX_QUERY_TOKENS);

      const scores: readonly BM25Result[] = documentStats.map((stats, index) => ({
        docIndex: index,
        score: computeBm25Score(
          queryTerms,
          stats,
          documentFrequencies,
          totalDocs,
          avgDocLength,
          k1,
          b
        ),
      }));

      return [...scores]
        .filter((r) => r.score > 0 && Number.isFinite(r.score))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    },
  };
};
