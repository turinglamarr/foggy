export interface TfidfIndex {
  readonly search: (query: string, topK: number) => readonly TfidfResult[];
}

export interface TfidfResult {
  readonly docIndex: number;
  readonly score: number;
}

interface TfidfVector {
  readonly terms: Readonly<Record<string, number>>;
  readonly magnitude: number;
}

const tokenize = (text: string): readonly string[] =>
  text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1);

const computeTf = (term: string, tokens: readonly string[]): number => {
  const count = tokens.filter((t) => t === term).length;
  return count > 0 ? 1 + Math.log(count) : 0;
};

const computeIdf = (
  term: string,
  documentFrequencies: Readonly<Record<string, number>>,
  totalDocs: number
): number => {
  const docFreq = documentFrequencies[term] ?? 0;
  return docFreq > 0 ? Math.log(totalDocs / docFreq) : 0;
};

const computeMagnitude = (vector: Readonly<Record<string, number>>): number => {
  const sumOfSquares = Object.values(vector).reduce(
    (sum, val) => sum + val * val,
    0
  );
  return Math.sqrt(sumOfSquares);
};

const cosineSimilarity = (v1: TfidfVector, v2: TfidfVector): number => {
  if (v1.magnitude === 0 || v2.magnitude === 0) {
    return 0;
  }

  let dotProduct = 0;

  for (const [term, weight1] of Object.entries(v1.terms)) {
    const weight2 = v2.terms[term];
    if (weight2 !== undefined) {
      dotProduct = dotProduct + weight1 * weight2;
    }
  }

  return dotProduct / (v1.magnitude * v2.magnitude);
};

export const createTfidfIndex = (documents: readonly string[]): TfidfIndex => {
  const tokenizedDocs = documents.map(tokenize);

  const documentFrequencies: Record<string, number> = {};

  for (const tokens of tokenizedDocs) {
    const uniqueTerms = [...new Set(tokens)];
    for (const term of uniqueTerms) {
      documentFrequencies[term] = (documentFrequencies[term] ?? 0) + 1;
    }
  }

  const totalDocs = documents.length;

  const documentVectors: readonly TfidfVector[] = tokenizedDocs.map(
    (tokens) => {
      const terms: Record<string, number> = {};
      const uniqueTerms = [...new Set(tokens)];

      for (const term of uniqueTerms) {
        const tf = computeTf(term, tokens);
        const idf = computeIdf(term, documentFrequencies, totalDocs);
        terms[term] = tf * idf;
      }

      return {
        terms,
        magnitude: computeMagnitude(terms),
      };
    }
  );

  return {
    search: (query: string, topK: number): readonly TfidfResult[] => {
      const queryTokens = tokenize(query);
      const queryTerms: Record<string, number> = {};
      const uniqueQueryTerms = [...new Set(queryTokens)];

      for (const term of uniqueQueryTerms) {
        const tf = computeTf(term, queryTokens);
        const idf = computeIdf(term, documentFrequencies, totalDocs);
        queryTerms[term] = tf * idf;
      }

      const queryVector: TfidfVector = {
        terms: queryTerms,
        magnitude: computeMagnitude(queryTerms),
      };

      const scores: TfidfResult[] = documentVectors.map((docVector, index) => ({
        docIndex: index,
        score: cosineSimilarity(queryVector, docVector),
      }));

      return scores
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    },
  };
};
