import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const MAX_STEPS = 8;

export const MAX_RETRY_ATTEMPTS = 3;

export const MAX_SYNTHESIS_ATTEMPTS = 2;

export const RAG_TOP_K = 4;

export const RAG_MIN_SCORE = 0.01;

export const RUNBOOKS_PATH = path.resolve(__dirname, "../corpus/runbooks");

export const CHECKPOINTS_PATH = path.resolve(
  process.cwd(),
  ".foggy/checkpoints.sqlite"
);

export const isDebugMode = (): boolean =>
  process.env["FOGGY_DEBUG"] === "true";
