# Foggy

A standalone public example implementing a closed-loop LangGraph.js investigation agent. Runs from natural-language question to grounded A2UI card bundle. 100% offline capable with zero AWS and zero API keys.

## Architecture

```mermaid
flowchart TD
    START((Start)) --> IG[input_guardrail]
    
    IG -->|blocked| FA[format_a2ui_cards]
    IG -->|pass| PI[plan_investigation]
    
    PI --> FT[fetch_telemetry]
    
    FT -->|success| DA[detect_anomalies]
    FT -->|exhausted| DR[degraded_report]
    
    DA --> RR[retrieve_runbooks]
    RR --> SD[synthesize_diagnosis]
    SD --> OG[output_guardrail]
    
    OG -->|repair| SD
    OG -->|pass| FA
    OG -->|fail_closed| FA
    
    DR --> FA
    FA --> END((End))
    
    subgraph Deterministic Nodes
        IG
        FT
        DA
        RR
        OG
        DR
        FA
    end
    
    subgraph LLM Nodes
        PI
        SD
    end
```

## Features

- 7 deterministic nodes + 2 LLM nodes in a directed graph
- Input guardrail with PII redaction and cross-tenant blocking
- Output guardrail with 100% citation verification and repair loop
- Local hybrid BM25 + TF-IDF RAG with curated runbook corpus
- Automatic retry with exponential backoff for transient failures
- Degraded mode fallback when telemetry is unreachable
- A2UI card bundle output aligned with @foggle/a2ui-cards v1.0

## Quickstart

```bash
# Install dependencies
npm install

# Run the demo (100% offline with fixtures)
npm run demo

# Run all tests
npm test

# Run the eval harness
npm run eval

# Type check
npm run typecheck

# Lint
npm run lint
```

## LLM Configuration

The agent runs 100% offline by default using `MockLlmClient`. To use a live LLM:

1. Copy `.env.example` to `.env`
2. Set your xAI API key:

```bash
XAI_API_KEY=your_api_key_here
FOGGY_LLM_MODE=live
FOGGY_LLM_MODEL=grok-3-mini
```

The agent uses the xAI OpenAI-compatible API at `https://api.x.ai/v1/chat/completions`.

## Optional Langfuse Tracing

Langfuse export is opt-in and stays 100% offline by default. Leave `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` unset or blank and Foggy makes zero Langfuse network calls.

To enable tracing, set both keys. `LANGFUSE_BASE_URL` is optional and defaults to `https://cloud.langfuse.com`.

```bash
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_BASE_URL=https://cloud.langfuse.com
```

When enabled, Foggy posts a post-guardrail run summary after `format_a2ui_cards`. The exporter uses Node `fetch` against `POST ${origin}/api/public/ingestion` with HTTP Basic Auth. `LANGFUSE_BASE_URL` is checked with the same SSRF-safe HTTPS validator used for telemetry (`validateHttpsUrl`). Explicit `createLangfuseExporter` calls throw on unsafe, non-HTTPS, or private-IP URLs. Env auto-wiring degrades to a no-op when the URL is invalid, so `npm run demo` and `npm run eval` keep running.

Only redacted data leaves the process. The exporter runs a unified telemetry redactor over every exported string and object key, including Langfuse keys, Basic Auth material, configured credentials, emails, IPs, and URLs. Caller-supplied `input.trace` is stripped before `graph.invoke`. `sessionId` is tenant-scoped as `${sessionProjectId}:${threadId}`. If `guardrailStatus` is not `passed`, exported `diagnosis` is `null` and `guardrailViolations` are safe category tokens only. Fetch errors, timeouts, and non-2xx responses are swallowed so an investigation run still returns its normal state. `LANGFUSE_SECRET_KEY` and `Authorization` headers are never written to traces, errors, or return values.

## Project Structure

```
foggy/
├── src/
│   ├── types/          # Zod schemas and TypeScript types
│   ├── llm/            # LLM client adapters (Mock, Grok)
│   ├── telemetry/      # Telemetry client adapters
│   ├── rag/            # Hybrid BM25 + TF-IDF search
│   ├── nodes/          # Graph node implementations
│   ├── graph/          # LangGraph builder
│   └── trace/          # Structured tracing and optional Langfuse export
├── corpus/runbooks/    # Curated markdown runbooks
├── tests/              # Vitest unit and integration tests
├── eval/               # 10-case evaluation harness
└── demo/               # CLI demo script
```

## State Schema

The investigation state uses LangGraph's Annotation system with explicit reducers:

| Field | Type | Description |
|-------|------|-------------|
| threadId | string | Unique conversation thread identifier |
| projectId | string | Target project for telemetry queries |
| sessionProjectId | string | Session-scoped project (must match projectId) |
| ownerProjectId | string | Immutable checkpoint owner, set on first successful input guardrail |
| query | string | Natural language investigation query |
| timeWindow | TimeWindow | Date range for telemetry lookup |
| intent | Intent | Extracted route, browser, and metric types |
| rollups | RollupRecord[] | Raw telemetry aggregations |
| anomalies | AnomalyFinding[] | Detected metric anomalies |
| retrievedDocs | CitedChunk[] | RAG-retrieved runbook excerpts |
| diagnosis | Diagnosis | Grounded analysis with citations |
| a2uiPayload | CardBundle | Final A2UI output |
| stepCount | number | Current step (max 8) |
| guardrailStatus | string | pending, passed, or blocked |
| trace | TraceEvent[] | Structured observability events |

## Node Descriptions

### Deterministic Nodes

1. **input_guardrail**: Validates projectId matches session, redacts PII, blocks injection attempts, enforces step limit
2. **fetch_telemetry**: Retrieves rollup data with bounded in-node retry (up to 2 retries) so a single run stays within MAX_STEPS (8). Checkpoint keys are tenant-scoped as `${sessionProjectId}:${threadId}` via MemorySaver.
3. **detect_anomalies**: Computes error rate spikes, INP/LCP regressions, conversion drops
4. **retrieve_runbooks**: Hybrid BM25 + TF-IDF search over curated markdown corpus
5. **output_guardrail**: Validates diagnosis schema, verifies citations exist, checks numeric grounding
6. **degraded_report**: Builds safe fallback diagnosis when telemetry fails
7. **format_a2ui_cards**: Produces Zod-validated A2UI card bundle

### LLM Nodes

1. **plan_investigation**: Extracts intent (route, browser, metrics) from natural language
2. **synthesize_diagnosis**: Generates grounded diagnosis with runbook citations

## Guardrails

### Input Guardrail

- Blocks cross-tenant queries (projectId must equal sessionProjectId)
- Redacts emails, Bearer tokens, Foggle write keys, credit cards
- Blocks prompt injection attempting to switch project scope
- Enforces MAX_STEPS (8) limit

### Output Guardrail

- Validates diagnosis against Zod schema
- 100% citation verification (every citation must exist in retrievedDocs)
- Numeric grounding check against anomalies and rollups
- PII sweep on output strings
- Repair-once loop for validation failures

## Testing

```bash
# Run all tests
npm test

# Run specific test file
npm test -- tests/unit/input-guardrail.test.ts

# Run with coverage
npm test -- --coverage
```

## Evaluation

The eval harness runs 10 golden cases and scores on:

- Intent accuracy
- Anomaly recall
- Citation precision (must be 100%)
- A2UI schema validity (must be 100%)
- Latency budget (< 2000ms in fixture mode)

```bash
npm run eval
```

## Code Standards

- TypeScript strict mode with noUncheckedIndexedAccess
- Small pure functional blocks
- Strict immutability (readonly types, no mutations)
- No nested if statements (use early returns and guards)
- Unidirectional data flow

## License

MIT
