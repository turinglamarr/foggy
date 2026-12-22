/**
 * Thread ID validation for tenant-scoped checkpoint keys.
 * Rejects dangerous characters that could enable checkpoint injection.
 */

const hasInvalidThreadIdChar = (threadId: string): boolean => {
  const invalidChars = /[:\s]/;
  if (invalidChars.test(threadId)) return true;

  return threadId.split("").some((char) => {
    const code = char.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
};

export interface ThreadIdValidationResult {
  readonly valid: boolean;
  readonly error?: string;
}

export const validateThreadId = (threadId: string): ThreadIdValidationResult => {
  if (threadId.length === 0) {
    return { valid: false, error: "Thread ID cannot be empty" };
  }

  if (threadId.length > 128) {
    return { valid: false, error: "Thread ID exceeds maximum length of 128 characters" };
  }

  if (hasInvalidThreadIdChar(threadId)) {
    return { valid: false, error: "Thread ID contains invalid characters (colon, whitespace, or control characters)" };
  }

  return { valid: true };
};

export const buildCheckpointKey = (
  sessionProjectId: string,
  threadId: string
): string => `${sessionProjectId}:${threadId}`;
