import { describe, it, expect } from "vitest";
import { createHybridSearchIndex } from "../../src/rag/hybrid-search.js";
import { chunkMarkdownFile } from "../../src/rag/chunker.js";
import type { RawChunk } from "../../src/rag/chunker.js";

const sampleMarkdown = `# Safari WebKit Issues

## Payment Sheet Problems

Safari has unique timeout handling for the Payment Request API. When the payment sheet takes too long to render, it throws a SafariPaymentSheetTimeout error.

## INP Regressions

WebKit handles interaction timing differently than Chrome. Long tasks on the main thread can cause elevated INP values on Safari.

## Cookie Handling

Safari ITP (Intelligent Tracking Prevention) can affect session cookies and checkout flows.
`;

describe("chunkMarkdownFile", () => {
  it("extracts title from first heading", () => {
    const chunks = chunkMarkdownFile("test.md", sampleMarkdown);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0]?.title).toBe("Safari WebKit Issues");
  });

  it("builds heading path for sections", () => {
    const chunks = chunkMarkdownFile("test.md", sampleMarkdown);
    const paymentChunk = chunks.find((c) =>
      c.heading.includes("Payment Sheet")
    );
    expect(paymentChunk).toBeDefined();
  });

  it("generates unique docIds for each chunk", () => {
    const chunks = chunkMarkdownFile("test.md", sampleMarkdown);
    const docIds = chunks.map((c) => c.docId);
    const uniqueDocIds = new Set(docIds);
    expect(uniqueDocIds.size).toBe(docIds.length);
  });

  it("includes section content in chunks", () => {
    const chunks = chunkMarkdownFile("test.md", sampleMarkdown);
    const hasPaymentContent = chunks.some((c) =>
      c.content.includes("Payment Request API")
    );
    expect(hasPaymentContent).toBe(true);
  });
});

describe("createHybridSearchIndex", () => {
  const testChunks: readonly RawChunk[] = [
    {
      docId: "safari-payment-s1-c0",
      title: "Safari Issues",
      heading: "Payment Sheet",
      content:
        "Safari Payment Request API timeout causes SafariPaymentSheetTimeout errors on checkout",
    },
    {
      docId: "safari-inp-s2-c0",
      title: "Safari Issues",
      heading: "INP Problems",
      content:
        "INP regression on Safari due to main thread blocking during interactions",
    },
    {
      docId: "cors-beacon-s1-c0",
      title: "CORS Guide",
      heading: "Beacon Drops",
      content:
        "CORS configuration errors cause beacon telemetry drops and CORSBeaconDropped errors",
    },
    {
      docId: "vitals-lcp-s1-c0",
      title: "Core Web Vitals",
      heading: "LCP Optimization",
      content:
        "Largest Contentful Paint optimization requires preloading critical resources and images",
    },
  ];

  it("returns relevant results for Safari payment query", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search("Safari payment checkout errors", 4, 0.001);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.docId).toBe("safari-payment-s1-c0");
  });

  it("returns relevant results for INP query", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search("INP regression interaction", 4, 0.001);

    expect(results.length).toBeGreaterThan(0);
    const inpResult = results.find((r) => r.docId === "safari-inp-s2-c0");
    expect(inpResult).toBeDefined();
  });

  it("returns relevant results for CORS query", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search("CORS beacon dropped errors", 4, 0.001);

    expect(results.length).toBeGreaterThan(0);
    const corsResult = results.find((r) => r.docId === "cors-beacon-s1-c0");
    expect(corsResult).toBeDefined();
  });

  it("returns empty results when query has no matches above threshold", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search(
      "completely unrelated database migration kubernetes",
      4,
      0.5
    );

    expect(results).toHaveLength(0);
  });

  it("respects topK limit", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search("Safari errors checkout", 2, 0.001);

    expect(results.length).toBeLessThanOrEqual(2);
  });

  it("respects minScore threshold", () => {
    const index = createHybridSearchIndex(testChunks);
    const lowThreshold = index.search("Safari", 10, 0.001);
    const highThreshold = index.search("Safari", 10, 0.5);

    expect(lowThreshold.length).toBeGreaterThanOrEqual(highThreshold.length);
  });

  it("includes score in results", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search("Safari payment", 4, 0.001);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.score).toBeGreaterThan(0);
  });

  it("includes excerpt in results", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search("Safari payment", 4, 0.001);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.excerpt.length).toBeGreaterThan(0);
  });

  it("sorts results by relevance score descending", () => {
    const index = createHybridSearchIndex(testChunks);
    const results = index.search("Safari errors", 4, 0.001);

    for (let i = 1; i < results.length; i++) {
      const current = results[i];
      const previous = results[i - 1];
      if (current !== undefined && previous !== undefined) {
        expect(previous.score).toBeGreaterThanOrEqual(current.score);
      }
    }
  });
});
