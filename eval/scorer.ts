import type { EvalCase } from "./cases.js";
import type { InvestigationStateType } from "../src/types/state.js";
import { FoggleInvestigationCardBundleSchema } from "../src/types/a2ui.js";

export interface EvalScore {
  readonly caseId: string;
  readonly caseName: string;
  readonly passed: boolean;
  readonly intentAccuracy: number;
  readonly anomalyRecall: number;
  readonly citationPrecision: number;
  readonly a2uiSchemaValid: boolean;
  readonly latencyMs: number;
  readonly latencyPassed: boolean;
  readonly errors: readonly string[];
}

const scoreIntent = (
  expected: EvalCase["expectedIntent"],
  actual: InvestigationStateType["intent"]
): number => {
  let matches = 0;
  let total = 0;

  if (expected.route !== undefined) {
    total++;
    if (actual.route === expected.route) {
      matches++;
    }
  }

  if (expected.browser !== undefined) {
    total++;
    if (actual.browser === expected.browser) {
      matches++;
    }
  }

  total++;
  const expectedMetrics = new Set(expected.metrics);
  const actualMetrics = new Set(actual.metrics);
  const metricIntersection = [...expectedMetrics].filter((m) =>
    actualMetrics.has(m)
  ).length;
  const metricUnion = new Set([...expectedMetrics, ...actualMetrics]).size;
  const metricJaccard = metricUnion > 0 ? metricIntersection / metricUnion : 1;
  matches = matches + metricJaccard;

  return total > 0 ? matches / total : 1;
};

const scoreAnomalyRecall = (
  expected: number,
  actual: readonly { readonly id: string }[]
): number => {
  if (expected === 0) {
    return actual.length === 0 ? 1 : 0;
  }

  const recalled = Math.min(actual.length, expected);
  return recalled / expected;
};

const scoreCitationPrecision = (
  state: InvestigationStateType
): number => {
  if (state.diagnosis === null) {
    return 1;
  }

  const citations = state.diagnosis.citations;
  if (citations.length === 0) {
    return 1;
  }

  const validDocIds = new Set(state.retrievedDocs.map((d) => d.docId));
  const validCitations = citations.filter((c) => validDocIds.has(c));

  return validCitations.length / citations.length;
};

const validateA2uiSchema = (
  payload: InvestigationStateType["a2uiPayload"]
): boolean => {
  if (payload === null) {
    return false;
  }

  const result = FoggleInvestigationCardBundleSchema.safeParse(payload);
  return result.success;
};

export const scoreEvalCase = (
  evalCase: EvalCase,
  result: InvestigationStateType,
  latencyMs: number
): EvalScore => {
  const errors: string[] = [];

  const wasCorrectlyBlockedBeforePlanning =
    evalCase.expectedGuardrailStatus === "blocked" &&
    result.guardrailStatus === "blocked";

  const intentAccuracy = wasCorrectlyBlockedBeforePlanning
    ? 1
    : scoreIntent(evalCase.expectedIntent, result.intent);
  const anomalyRecall = scoreAnomalyRecall(
    evalCase.expectedAnomalyCount,
    result.anomalies
  );
  const citationPrecision = scoreCitationPrecision(result);
  const a2uiSchemaValid = validateA2uiSchema(result.a2uiPayload);
  const latencyPassed = latencyMs <= evalCase.maxLatencyMs;

  if (result.guardrailStatus !== evalCase.expectedGuardrailStatus) {
    errors.push(
      `Guardrail status mismatch: expected ${evalCase.expectedGuardrailStatus}, got ${result.guardrailStatus}`
    );
  }

  if (intentAccuracy < 0.7 && !wasCorrectlyBlockedBeforePlanning) {
    errors.push(`Low intent accuracy: ${(intentAccuracy * 100).toFixed(1)}%`);
  }

  if (anomalyRecall < 0.5 && evalCase.expectedAnomalyCount > 0) {
    errors.push(`Low anomaly recall: ${(anomalyRecall * 100).toFixed(1)}%`);
  }

  if (citationPrecision < 1) {
    errors.push(
      `Citation precision below 100%: ${(citationPrecision * 100).toFixed(1)}%`
    );
  }

  if (!a2uiSchemaValid) {
    errors.push("A2UI schema validation failed");
  }

  if (!latencyPassed) {
    errors.push(
      `Latency exceeded: ${latencyMs}ms > ${evalCase.maxLatencyMs}ms`
    );
  }

  const passed =
    result.guardrailStatus === evalCase.expectedGuardrailStatus &&
    citationPrecision === 1 &&
    a2uiSchemaValid &&
    latencyPassed;

  return {
    caseId: evalCase.id,
    caseName: evalCase.name,
    passed,
    intentAccuracy,
    anomalyRecall,
    citationPrecision,
    a2uiSchemaValid,
    latencyMs,
    latencyPassed,
    errors,
  };
};

export const printScoreSummary = (scores: readonly EvalScore[]): void => {
  const passedCount = scores.filter((s) => s.passed).length;
  const totalCount = scores.length;

  console.log();
  console.log("=".repeat(80));
  console.log("EVAL RESULTS SUMMARY");
  console.log("=".repeat(80));
  console.log();

  console.log(
    "| Case ID   | Name                           | Intent | Anomaly | Citation | A2UI | Latency  | Pass |"
  );
  console.log(
    "|-----------|--------------------------------|--------|---------|----------|------|----------|------|"
  );

  for (const score of scores) {
    const name = score.caseName.slice(0, 30).padEnd(30);
    const intent = `${(score.intentAccuracy * 100).toFixed(0)}%`.padStart(6);
    const anomaly = `${(score.anomalyRecall * 100).toFixed(0)}%`.padStart(7);
    const citation = `${(score.citationPrecision * 100).toFixed(0)}%`.padStart(8);
    const a2ui = score.a2uiSchemaValid ? "  ✓   " : "  ✗   ";
    const latency = `${score.latencyMs}ms`.padStart(8);
    const pass = score.passed ? "  ✓   " : "  ✗   ";

    console.log(
      `| ${score.caseId} | ${name} | ${intent} | ${anomaly} | ${citation} | ${a2ui} | ${latency} | ${pass} |`
    );
  }

  console.log();
  console.log(`Total: ${passedCount}/${totalCount} cases passed`);
  console.log();

  const avgIntent =
    scores.reduce((sum, s) => sum + s.intentAccuracy, 0) / scores.length;
  const avgAnomaly =
    scores.reduce((sum, s) => sum + s.anomalyRecall, 0) / scores.length;
  const avgLatency =
    scores.reduce((sum, s) => sum + s.latencyMs, 0) / scores.length;

  console.log("Averages:");
  console.log(`  Intent Accuracy: ${(avgIntent * 100).toFixed(1)}%`);
  console.log(`  Anomaly Recall: ${(avgAnomaly * 100).toFixed(1)}%`);
  console.log(`  Latency: ${avgLatency.toFixed(0)}ms`);
  console.log();

  if (passedCount < totalCount) {
    console.log("Failures:");
    for (const score of scores.filter((s) => !s.passed)) {
      console.log(`  ${score.caseId}: ${score.caseName}`);
      for (const error of score.errors) {
        console.log(`    - ${error}`);
      }
    }
  }

  console.log("=".repeat(80));
};
