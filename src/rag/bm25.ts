export interface BM25Index {
  readonly search: (query: string, topK: number) => readonly BM25Result[];
}

export interface BM25Result {
  readonly docIndex: number;
  readonly score: number;
}

interface DocumentStats {
  readonly termFrequencies: Readonly<Record<string, number>>;
  readonly length: number;
}

const tokenize = (text: string): readonly string[] =>
  text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1);

const computeIdf = (
  term: string,
  documentFrequencies: Readonly<Record<string, number>>,
  totalDocs: number
): number => {
  const docFreq = documentFrequencies[term] ?? 0;
  return Math.log((totalDocs - docFreq + 0.5) / (docFreq + 0.5) + 1);
};

const computeBm25Score = (
  queryTerms: readonly string[],
  docStats: DocumentStats,
  documentFrequencies: Readonly<Record<string, number>>,
  totalDocs: number,
  avgDocLength: number,
  k1: number,
  b: number
): number => {
  let score = 0;

  for (const term of queryTerms) {
    const tf = docStats.termFrequencies[term] ?? 0;
    if (tf === 0) continue;

    const idf = computeIdf(term, documentFrequencies, totalDocs);
    const tfNormalized =
      (tf * (k1 + 1)) /
      (tf + k1 * (1 - b + b * (docStats.length / avgDocLength)));

    score = score + idf * tfNormalized;
  }

  return score;
};

export const createBM25Index = (
  documents: readonly string[],
  k1: number = 1.5,
  b: number = 0.75
): BM25Index => {
  const documentStats: readonly DocumentStats[] = documents.map((doc) => {
    const tokens = tokenize(doc);
    const termFrequencies: Record<string, number> = {};

    for (const token of tokens) {
      termFrequencies[token] = (termFrequencies[token] ?? 0) + 1;
    }

    return {
      termFrequencies,
      length: tokens.length,
    };
  });

  const documentFrequencies: Record<string, number> = {};

  for (const stats of documentStats) {
    const uniqueTerms = Object.keys(stats.termFrequencies);
    for (const term of uniqueTerms) {
      documentFrequencies[term] = (documentFrequencies[term] ?? 0) + 1;
    }
  }

  const totalDocs = documents.length;
  const avgDocLength =
    totalDocs > 0
      ? documentStats.reduce((sum, s) => sum + s.length, 0) / totalDocs
      : 0;

  return {
    search: (query: string, topK: number): readonly BM25Result[] => {
      const queryTerms = tokenize(query);

      const scores: BM25Result[] = documentStats.map((stats, index) => ({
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

      return scores
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    },
  };
};
