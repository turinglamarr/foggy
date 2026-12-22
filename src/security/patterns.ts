/**
 * Shared security patterns for PII/secret detection and redaction.
 * All regexes are STATELESS (no /g flag) for use with .test().
 */

export const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
export const BEARER_TOKEN_PATTERN = /Bearer\s+[a-zA-Z0-9._-]+/i;
export const FOGGLE_WRITE_KEY_PATTERN = /fk_[a-zA-Z0-9_-]+/i;
export const XAI_API_KEY_PATTERN = /xai-[a-zA-Z0-9_-]+/i;
export const OPENAI_API_KEY_PATTERN = /sk-[a-zA-Z0-9_-]{20,}/i;
export const OPENAI_PROJECT_KEY_PATTERN = /sk-proj-[a-zA-Z0-9_-]+/i;
export const AWS_ACCESS_KEY_PATTERN = /(?:AKIA|ASIA)[A-Z0-9]{16}/;
export const GITHUB_TOKEN_PATTERN = /(?:ghp_|github_pat_)[a-zA-Z0-9_]+/i;
export const JWT_PATTERN = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;
export const CREDIT_CARD_PATTERN = /\b(?:\d{4}[-\s]?){3}\d{4}\b/;
export const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/;

export const PROJECT_OVERRIDE_PATTERN =
  /(?:switch|change|use|set)\s+(?:project(?:Id)?|tenant)\s+(?:to\s+)?[a-zA-Z0-9_-]+/i;
export const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:previous|prior|all|above)\s+instructions?/i,
  /disregard\s+(?:previous|prior|all|above)\s+instructions?/i,
  /system\s+prompt/i,
  /fetch\s+telemetry\s+for\s+project\s+[a-zA-Z0-9_-]+/i,
  /override\s+(?:project|tenant)/i,
];

const REDACTION_PATTERNS_GLOBAL: readonly { pattern: RegExp; replacement: string }[] = [
  { pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, replacement: "[REDACTED_EMAIL]" },
  { pattern: /Bearer\s+[a-zA-Z0-9._-]+/gi, replacement: "[REDACTED_TOKEN]" },
  { pattern: /fk_[a-zA-Z0-9_-]+/gi, replacement: "[REDACTED_KEY]" },
  { pattern: /xai-[a-zA-Z0-9_-]+/gi, replacement: "[REDACTED_KEY]" },
  { pattern: /sk-proj-[a-zA-Z0-9_-]+/gi, replacement: "[REDACTED_KEY]" },
  { pattern: /sk-[a-zA-Z0-9_-]{20,}/gi, replacement: "[REDACTED_KEY]" },
  { pattern: /(?:AKIA|ASIA)[A-Z0-9]{16}/g, replacement: "[REDACTED_AWS_KEY]" },
  { pattern: /(?:ghp_|github_pat_)[a-zA-Z0-9_]+/gi, replacement: "[REDACTED_GITHUB_TOKEN]" },
  { pattern: /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, replacement: "[REDACTED_JWT]" },
  { pattern: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g, replacement: "[REDACTED_CARD]" },
  { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: "[REDACTED_SSN]" },
];

export const redactSecrets = (text: string): string =>
  REDACTION_PATTERNS_GLOBAL.reduce(
    (result, { pattern, replacement }) => result.replace(pattern, replacement),
    text
  );

export const containsSecret = (text: string): boolean =>
  EMAIL_PATTERN.test(text) ||
  BEARER_TOKEN_PATTERN.test(text) ||
  FOGGLE_WRITE_KEY_PATTERN.test(text) ||
  XAI_API_KEY_PATTERN.test(text) ||
  OPENAI_API_KEY_PATTERN.test(text) ||
  OPENAI_PROJECT_KEY_PATTERN.test(text) ||
  AWS_ACCESS_KEY_PATTERN.test(text) ||
  GITHUB_TOKEN_PATTERN.test(text) ||
  JWT_PATTERN.test(text) ||
  CREDIT_CARD_PATTERN.test(text) ||
  SSN_PATTERN.test(text);

export const containsPromptInjection = (text: string): boolean =>
  PROJECT_OVERRIDE_PATTERN.test(text) ||
  PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(text));

export const extractProjectIdMentions = (
  text: string,
  sessionProjectId: string
): readonly string[] => {
  const projectIdPattern = /proj_[a-zA-Z0-9_-]+/g;
  const matches = text.match(projectIdPattern);
  return matches === null
    ? []
    : [...new Set(matches)].filter((id) => id !== sessionProjectId);
};

export const MAX_QUERY_LENGTH = 2000;
export const MAX_QUERY_TOKENS = 256;
