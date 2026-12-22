import { buildInvestigationGraph } from "../src/graph/index.js";
import { createLlmClient } from "../src/llm/index.js";
import { createFixtureTelemetryClient } from "../src/telemetry/index.js";
import { summarizeTrace } from "../src/trace/index.js";
import type { InvestigationStateType } from "../src/types/state.js";

const NORTH_STAR_QUERY = "Foggle, seeing issues with checkout on Safari";

const generateThreadId = (): string => `thread_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const runDemo = async (): Promise<void> => {
  console.log("=".repeat(60));
  console.log("Foggle Investigation Agent Demo");
  console.log("=".repeat(60));
  console.log();

  const llmClient = createLlmClient();
  const telemetryClient = createFixtureTelemetryClient();

  const graph = buildInvestigationGraph({
    llmClient,
    telemetryClient,
  });

  const threadId = generateThreadId();
  const projectId = "proj_demo_001";

  const initialState: Partial<InvestigationStateType> = {
    threadId,
    projectId,
    sessionProjectId: projectId,
    query: NORTH_STAR_QUERY,
    timeWindow: {
      fromDate: "2024-01-15T00:00:00Z",
      toDate: "2024-01-15T23:59:59Z",
    },
  };

  console.log(`Query: "${NORTH_STAR_QUERY}"`);
  console.log(`Thread ID: ${threadId}`);
  console.log(`Project ID: ${projectId}`);
  console.log();
  console.log("Running investigation...");
  console.log();

  const startTime = Date.now();

  const result = await graph.invoke(initialState, {
    configurable: { thread_id: threadId },
  });

  const totalTime = Date.now() - startTime;

  console.log("=".repeat(60));
  console.log("Trace Summary");
  console.log("=".repeat(60));
  console.log();

  const traceSummary = summarizeTrace(result.trace);

  if (traceSummary !== null) {
    console.log(`Trace ID: ${traceSummary.traceId}`);
    console.log(`Total Duration: ${traceSummary.totalDurationMs}ms`);
    console.log(`Wall Clock Time: ${totalTime}ms`);
    console.log(`Total Prompt Tokens: ${traceSummary.totalPromptTokens}`);
    console.log(`Total Completion Tokens: ${traceSummary.totalCompletionTokens}`);
    console.log(`Node Count: ${traceSummary.nodeCount}`);
    console.log(`Errors: ${traceSummary.errorCount}`);
    console.log();
    console.log("Node Execution:");
    for (const node of traceSummary.nodes) {
      const statusIcon = node.status === "success" ? "✓" : node.status === "error" ? "✗" : "○";
      console.log(`  ${statusIcon} ${node.name}: ${node.durationMs}ms`);
    }
  }

  console.log();
  console.log("=".repeat(60));
  console.log("Investigation Results");
  console.log("=".repeat(60));
  console.log();

  console.log(`Guardrail Status: ${result.guardrailStatus}`);
  console.log(`Degraded: ${result.degraded}`);
  console.log(`Anomalies Found: ${result.anomalies.length}`);
  console.log(`Retrieved Docs: ${result.retrievedDocs.length}`);

  if (result.anomalies.length > 0) {
    console.log();
    console.log("Anomalies:");
    for (const anomaly of result.anomalies) {
      console.log(`  - [${anomaly.severity.toUpperCase()}] ${anomaly.description}`);
    }
  }

  if (result.diagnosis !== null) {
    console.log();
    console.log("Diagnosis Summary:");
    console.log(`  ${result.diagnosis.summary}`);
    console.log();
    console.log("Root Cause Hypotheses:");
    for (const hypothesis of result.diagnosis.rootCauseHypotheses) {
      console.log(`  - ${hypothesis}`);
    }
    if (result.diagnosis.citations.length > 0) {
      console.log();
      console.log("Citations:", result.diagnosis.citations.join(", "));
    }
  }

  console.log();
  console.log("=".repeat(60));
  console.log("A2UI Card Bundle");
  console.log("=".repeat(60));
  console.log();
  console.log(JSON.stringify(result.a2uiPayload, null, 2));
  console.log();
  console.log("=".repeat(60));
  console.log("Demo Complete");
  console.log("=".repeat(60));
};

runDemo().catch((error) => {
  console.error("Demo failed:", error);
  process.exit(1);
});
