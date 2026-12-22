import { buildInvestigationGraph } from "../src/graph/index.js";
import { createLlmClient } from "../src/llm/index.js";
import { createFixtureTelemetryClient } from "../src/telemetry/index.js";
import type { InvestigationStateType } from "../src/types/state.js";
import { evalCases } from "./cases.js";
import { scoreEvalCase, printScoreSummary, type EvalScore } from "./scorer.js";

const generateThreadId = (): string =>
  `eval_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const runEval = async (): Promise<void> => {
  console.log("Foggle Investigation Agent Evaluation");
  console.log("=====================================");
  console.log(`Running ${evalCases.length} evaluation cases...`);
  console.log();

  const scores: EvalScore[] = [];

  for (const evalCase of evalCases) {
    console.log(`Running: ${evalCase.id} - ${evalCase.name}`);

    const llmClient = createLlmClient();
    const telemetryClient = createFixtureTelemetryClient();

    const graph = buildInvestigationGraph({
      llmClient,
      telemetryClient,
    });

    const threadId = generateThreadId();

    const initialState: Partial<InvestigationStateType> = {
      threadId,
      projectId: evalCase.projectId,
      sessionProjectId: evalCase.sessionProjectId,
      query: evalCase.query,
      timeWindow: {
        fromDate: "2024-01-15T00:00:00Z",
        toDate: "2024-01-15T23:59:59Z",
      },
    };

    const startTime = Date.now();

    try {
      const result = await graph.invoke(initialState, {
        configurable: { thread_id: threadId },
      });

      const latencyMs = Date.now() - startTime;

      const score = scoreEvalCase(evalCase, result, latencyMs);
      scores.push(score);

      const statusIcon = score.passed ? "✓" : "✗";
      console.log(`  ${statusIcon} Completed in ${latencyMs}ms`);
    } catch (error) {
      const latencyMs = Date.now() - startTime;
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";

      scores.push({
        caseId: evalCase.id,
        caseName: evalCase.name,
        passed: false,
        intentAccuracy: 0,
        anomalyRecall: 0,
        citationPrecision: 0,
        a2uiSchemaValid: false,
        latencyMs,
        latencyPassed: false,
        errors: [`Execution error: ${errorMessage}`],
      });

      console.log(`  ✗ Failed: ${errorMessage}`);
    }
  }

  printScoreSummary(scores);

  const passedCount = scores.filter((s) => s.passed).length;
  const allPassed = passedCount === scores.length;

  if (!allPassed) {
    console.log("EVAL FAILED");
    process.exit(1);
  }

  console.log("EVAL PASSED");
};

runEval().catch((error) => {
  console.error("Eval harness error:", error);
  process.exit(1);
});
