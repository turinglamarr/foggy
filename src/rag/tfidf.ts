import { MAX_QUERY_LENGTH, MAX_QUERY_TOKENS } from "../security/index.js";

export interface TfidfIndex {
  readonly search: (query: string, topK: number) => readonly TfidfResult[];
}

export interface TfidfResult {
  readonly docIndex: number;
  readonly score: number;
}

interface TfidfVector {
  readonly terms: Map<string, number>;
  readonly magnitude: number;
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

const computeTf = (termCount: number): number =>
  termCount > 0 ? 1 + Math.log(termCount) : 0;

const computeIdf = (
  term: string,
  documentFrequencies: Map<string, number>,
  totalDocs: number
): number => {
  const docFreq = documentFrequencies.get(term) ?? 0;
  return docFreq > 0 ? Math.log(totalDocs / docFreq) : 0;
};

const computeMagnitude = (vector: Map<string, number>): number => {
  let sumOfSquares = 0;
  vector.forEach((val) => {
    sumOfSquares = sumOfSquares + val * val;
  });
  return Math.sqrt(sumOfSquares);
};

const cosineSimilarity = (v1: TfidfVector, v2: TfidfVector): number => {
  if (v1.magnitude === 0 || v2.magnitude === 0) {
    return 0;
  }

  let dotProduct = 0;

  v1.terms.forEach((weight1, term) => {
    const weight2 = v2.terms.get(term);
    if (weight2 !== undefined) {
      dotProduct = dotProduct + weight1 * weight2;
    }
  });

  return dotProduct / (v1.magnitude * v2.magnitude);
};

export const createTfidfIndex = (documents: readonly string[]): TfidfIndex => {
  const tokenizedDocs = documents.map(tokenize);

  const documentFrequencies = new Map<string, number>();

  tokenizedDocs.forEach((tokens) => {
    const uniqueTerms = new Set(tokens);
    uniqueTerms.forEach((term) => {
      const current = documentFrequencies.get(term) ?? 0;
      documentFrequencies.set(term, current + 1);
    });
  });

  const totalDocs = documents.length;

  const documentVectors: readonly TfidfVector[] = tokenizedDocs.map(
    (tokens) => {
      const termCounts = computeTermFrequencies(tokens);
      const terms = new Map<string, number>();

      termCounts.forEach((count, term) => {
        const tf = computeTf(count);
        const idf = computeIdf(term, documentFrequencies, totalDocs);
        const tfidf = tf * idf;
        if (Number.isFinite(tfidf)) {
          terms.set(term, tfidf);
        }
      });

      return {
        terms,
        magnitude: computeMagnitude(terms),
      };
    }
  );

  return {
    search: (query: string, topK: number): readonly TfidfResult[] => {
      const cappedQuery = query.slice(0, MAX_QUERY_LENGTH);
      const allQueryTokens = tokenize(cappedQuery);
      const queryTokens = allQueryTokens.slice(0, MAX_QUERY_TOKENS);

      const queryTermCounts = computeTermFrequencies(queryTokens);
      const queryTerms = new Map<string, number>();

      queryTermCounts.forEach((count, term) => {
        const tf = computeTf(count);
        const idf = computeIdf(term, documentFrequencies, totalDocs);
        const tfidf = tf * idf;
        if (Number.isFinite(tfidf)) {
          queryTerms.set(term, tfidf);
        }
      });

      const queryVector: TfidfVector = {
        terms: queryTerms,
        magnitude: computeMagnitude(queryTerms),
      };

      const scores: readonly TfidfResult[] = documentVectors.map((docVector, index) => ({
        docIndex: index,
        score: cosineSimilarity(queryVector, docVector),
      }));

      return [...scores]
        .filter((r) => r.score > 0 && Number.isFinite(r.score))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    },
  };
};
