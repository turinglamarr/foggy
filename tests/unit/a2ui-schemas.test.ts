import { describe, it, expect } from "vitest";
import {
  FoggleInvestigationCardBundleSchema,
  ConformanceCardSchema,
  HighlightsCardSchema,
  AiHelperCardSchema,
  KpiSchema,
  HighlightRowSchema,
  FunnelStepSchema,
} from "../../src/types/a2ui.js";

describe("KpiSchema", () => {
  it("validates valid KPI with trend", () => {
    const kpi = { label: "active today", value: "12.5k", trend: "up" };
    expect(KpiSchema.safeParse(kpi).success).toBe(true);
  });

  it("validates KPI without trend", () => {
    const kpi = { label: "smooth visits", value: "95%" };
    expect(KpiSchema.safeParse(kpi).success).toBe(true);
  });

  it("rejects invalid trend value", () => {
    const kpi = { label: "test", value: "100", trend: "invalid" };
    expect(KpiSchema.safeParse(kpi).success).toBe(false);
  });
});

describe("HighlightRowSchema", () => {
  it("validates valid highlight row", () => {
    const row = {
      id: "row_1",
      label: "Error rate spike on /checkout",
      severity: "high",
      deltaPercent: 150.5,
    };
    expect(HighlightRowSchema.safeParse(row).success).toBe(true);
  });

  it("validates row with sparkline", () => {
    const row = {
      id: "row_1",
      label: "INP regression",
      severity: "medium",
      deltaPercent: 40,
      sparkline: [
        { timestamp: "2024-01-15T10:00:00Z", value: 150 },
        { timestamp: "2024-01-15T11:00:00Z", value: 180 },
      ],
    };
    expect(HighlightRowSchema.safeParse(row).success).toBe(true);
  });

  it("validates all severity levels", () => {
    for (const severity of ["low", "medium", "high", "critical"]) {
      const row = {
        id: "row_1",
        label: "Test",
        severity,
        deltaPercent: 10,
      };
      expect(HighlightRowSchema.safeParse(row).success).toBe(true);
    }
  });
});

describe("FunnelStepSchema", () => {
  it("validates valid funnel step", () => {
    const step = { label: "Visit", value: 1000, percent: 100 };
    expect(FunnelStepSchema.safeParse(step).success).toBe(true);
  });

  it("requires all fields", () => {
    expect(FunnelStepSchema.safeParse({ label: "Visit" }).success).toBe(false);
    expect(
      FunnelStepSchema.safeParse({ label: "Visit", value: 100 }).success
    ).toBe(false);
  });
});

describe("ConformanceCardSchema", () => {
  it("validates valid conformance card", () => {
    const card = {
      type: "conformance",
      status: "healthy",
      kpis: [
        { label: "active today", value: "10k" },
        { label: "smooth visits", value: "95%" },
        { label: "load time", value: "120ms" },
      ],
    };
    expect(ConformanceCardSchema.safeParse(card).success).toBe(true);
  });

  it("validates all status values", () => {
    for (const status of ["healthy", "degraded", "error"]) {
      const card = {
        type: "conformance",
        status,
        kpis: [{ label: "test", value: "100" }],
      };
      expect(ConformanceCardSchema.safeParse(card).success).toBe(true);
    }
  });

  it("enforces max 3 KPIs", () => {
    const card = {
      type: "conformance",
      status: "healthy",
      kpis: [
        { label: "1", value: "1" },
        { label: "2", value: "2" },
        { label: "3", value: "3" },
        { label: "4", value: "4" },
      ],
    };
    expect(ConformanceCardSchema.safeParse(card).success).toBe(false);
  });
});

describe("HighlightsCardSchema", () => {
  it("validates valid highlights card", () => {
    const card = {
      type: "highlights",
      rows: [
        { id: "1", label: "Issue 1", severity: "high", deltaPercent: 50 },
        { id: "2", label: "Issue 2", severity: "medium", deltaPercent: 20 },
      ],
    };
    expect(HighlightsCardSchema.safeParse(card).success).toBe(true);
  });

  it("enforces max 3 rows (Miller's Law)", () => {
    const card = {
      type: "highlights",
      rows: [
        { id: "1", label: "1", severity: "low", deltaPercent: 1 },
        { id: "2", label: "2", severity: "low", deltaPercent: 2 },
        { id: "3", label: "3", severity: "low", deltaPercent: 3 },
        { id: "4", label: "4", severity: "low", deltaPercent: 4 },
      ],
    };
    expect(HighlightsCardSchema.safeParse(card).success).toBe(false);
  });

  it("allows empty rows", () => {
    const card = { type: "highlights", rows: [] };
    expect(HighlightsCardSchema.safeParse(card).success).toBe(true);
  });
});

describe("AiHelperCardSchema", () => {
  it("validates valid AI helper card", () => {
    const card = {
      type: "ai-helper",
      funnelSteps: [
        { label: "Visit", value: 1000, percent: 100 },
        { label: "Browse", value: 800, percent: 80 },
        { label: "Add to Cart", value: 400, percent: 40 },
        { label: "Checkout", value: 200, percent: 20 },
      ],
      diagnosisSummary: "Safari users experiencing checkout issues",
      citations: [{ docId: "doc_001", title: "Safari Guide" }],
      tryAskingPills: [
        { id: "1", text: "Compare browsers" },
        { id: "2", text: "Show errors" },
        { id: "3", text: "What to fix" },
        { id: "4", text: "Full report" },
      ],
      copyPromptBrief: "What should I investigate next?",
    };
    expect(AiHelperCardSchema.safeParse(card).success).toBe(true);
  });

  it("requires exactly 4 funnel steps", () => {
    const card = {
      type: "ai-helper",
      funnelSteps: [
        { label: "Visit", value: 1000, percent: 100 },
        { label: "Browse", value: 800, percent: 80 },
        { label: "Checkout", value: 200, percent: 20 },
      ],
      diagnosisSummary: "Test",
      citations: [],
      tryAskingPills: [
        { id: "1", text: "1" },
        { id: "2", text: "2" },
        { id: "3", text: "3" },
        { id: "4", text: "4" },
      ],
      copyPromptBrief: "Test",
    };
    expect(AiHelperCardSchema.safeParse(card).success).toBe(false);
  });

  it("requires exactly 4 try asking pills", () => {
    const card = {
      type: "ai-helper",
      funnelSteps: [
        { label: "Visit", value: 1000, percent: 100 },
        { label: "Browse", value: 800, percent: 80 },
        { label: "Add to Cart", value: 400, percent: 40 },
        { label: "Checkout", value: 200, percent: 20 },
      ],
      diagnosisSummary: "Test",
      citations: [],
      tryAskingPills: [
        { id: "1", text: "1" },
        { id: "2", text: "2" },
      ],
      copyPromptBrief: "Test",
    };
    expect(AiHelperCardSchema.safeParse(card).success).toBe(false);
  });
});

describe("FoggleInvestigationCardBundleSchema", () => {
  const validBundle = {
    version: "1.0",
    threadId: "thread_123",
    projectId: "proj_001",
    timestamp: "2024-01-15T12:00:00Z",
    conformanceCard: {
      type: "conformance",
      status: "healthy",
      kpis: [{ label: "active today", value: "10k" }],
    },
    highlightsCard: {
      type: "highlights",
      rows: [],
    },
    aiHelperCard: {
      type: "ai-helper",
      funnelSteps: [
        { label: "Visit", value: 1000, percent: 100 },
        { label: "Browse", value: 800, percent: 80 },
        { label: "Add to Cart", value: 400, percent: 40 },
        { label: "Checkout", value: 200, percent: 20 },
      ],
      diagnosisSummary: "All systems healthy",
      citations: [],
      tryAskingPills: [
        { id: "1", text: "1" },
        { id: "2", text: "2" },
        { id: "3", text: "3" },
        { id: "4", text: "4" },
      ],
      copyPromptBrief: "What should I check?",
    },
  };

  it("validates complete bundle", () => {
    expect(FoggleInvestigationCardBundleSchema.safeParse(validBundle).success).toBe(
      true
    );
  });

  it("requires version 1.0", () => {
    const invalid = { ...validBundle, version: "2.0" };
    expect(FoggleInvestigationCardBundleSchema.safeParse(invalid).success).toBe(
      false
    );
  });

  it("requires all cards", () => {
    const noConformance = { ...validBundle };
    delete (noConformance as Record<string, unknown>)["conformanceCard"];
    expect(
      FoggleInvestigationCardBundleSchema.safeParse(noConformance).success
    ).toBe(false);

    const noHighlights = { ...validBundle };
    delete (noHighlights as Record<string, unknown>)["highlightsCard"];
    expect(
      FoggleInvestigationCardBundleSchema.safeParse(noHighlights).success
    ).toBe(false);

    const noAiHelper = { ...validBundle };
    delete (noAiHelper as Record<string, unknown>)["aiHelperCard"];
    expect(FoggleInvestigationCardBundleSchema.safeParse(noAiHelper).success).toBe(
      false
    );
  });

  it("requires threadId and projectId", () => {
    const noThread = { ...validBundle, threadId: undefined };
    expect(FoggleInvestigationCardBundleSchema.safeParse(noThread).success).toBe(
      false
    );

    const noProject = { ...validBundle, projectId: undefined };
    expect(FoggleInvestigationCardBundleSchema.safeParse(noProject).success).toBe(
      false
    );
  });
});
