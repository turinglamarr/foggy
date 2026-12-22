import { Annotation } from "@langchain/langgraph";
import type { TimeWindow, Intent, RollupRecord, AnomalyFinding } from "./telemetry.js";
import type { CitedChunk, Diagnosis, TraceEvent, GuardrailStatus } from "./diagnosis.js";
import type { FoggleInvestigationCardBundle } from "./a2ui.js";

const appendReducer = <T>(
  current: readonly T[],
  update: readonly T[]
): readonly T[] => [...current, ...update];

const replaceReducer = <T>(
  _current: T,
  update: T
): T => update;

const incrementReducer = (current: number, update: number): number =>
  current + update;

const mergeRetryReducer = (
  current: Readonly<Record<string, number>>,
  update: Readonly<Record<string, number>>
): Readonly<Record<string, number>> => ({ ...current, ...update });

const preserveFirstNonEmptyReducer = (current: string, update: string): string =>
  current !== "" ? current : update;

export const InvestigationState = Annotation.Root({
  threadId: Annotation<string>({ reducer: replaceReducer, default: () => "" }),
  projectId: Annotation<string>({ reducer: replaceReducer, default: () => "" }),
  sessionProjectId: Annotation<string>({ reducer: replaceReducer, default: () => "" }),
  ownerProjectId: Annotation<string>({
    reducer: preserveFirstNonEmptyReducer,
    default: () => "",
  }),
  query: Annotation<string>({ reducer: replaceReducer, default: () => "" }),
  timeWindow: Annotation<TimeWindow>({
    reducer: replaceReducer,
    default: () => ({ fromDate: "", toDate: "" }),
  }),

  intent: Annotation<Intent>({
    reducer: replaceReducer,
    default: () => ({ metrics: [] }),
  }),

  rollups: Annotation<readonly RollupRecord[]>({
    reducer: replaceReducer,
    default: () => [],
  }),
  anomalies: Annotation<readonly AnomalyFinding[]>({
    reducer: replaceReducer,
    default: () => [],
  }),
  retrievedDocs: Annotation<readonly CitedChunk[]>({
    reducer: replaceReducer,
    default: () => [],
  }),

  diagnosis: Annotation<Diagnosis | null>({
    reducer: replaceReducer,
    default: () => null,
  }),
  a2uiPayload: Annotation<FoggleInvestigationCardBundle | null>({
    reducer: replaceReducer,
    default: () => null,
  }),

  stepCount: Annotation<number>({
    reducer: incrementReducer,
    default: () => 0,
  }),
  retryCount: Annotation<Readonly<Record<string, number>>>({
    reducer: mergeRetryReducer,
    default: () => ({}),
  }),
  synthesisAttempts: Annotation<number>({
    reducer: incrementReducer,
    default: () => 0,
  }),
  validationFeedback: Annotation<string | null>({
    reducer: replaceReducer,
    default: () => null,
  }),

  guardrailStatus: Annotation<GuardrailStatus>({
    reducer: replaceReducer,
    default: () => "pending",
  }),
  guardrailViolations: Annotation<readonly string[]>({
    reducer: replaceReducer,
    default: () => [],
  }),

  degraded: Annotation<boolean>({
    reducer: replaceReducer,
    default: () => false,
  }),
  degradedReason: Annotation<string | null>({
    reducer: replaceReducer,
    default: () => null,
  }),

  trace: Annotation<readonly TraceEvent[]>({
    reducer: appendReducer,
    default: () => [],
  }),
});

export type InvestigationStateType = typeof InvestigationState.State;
