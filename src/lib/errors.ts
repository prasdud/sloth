/**
 * Errors crossing IPC are redacted structs: `{ code, message }`. Nothing else
 * (page text, API keys, headers) is allowed to reach the UI or a log, so this
 * module is the single place where an unknown thrown value becomes something
 * displayable.
 */

export interface DomainError {
  code: string;
  message: string;
}

const FALLBACK: DomainError = {
  code: "unknown",
  message: "Something went wrong.",
};

/** Matches provider-style secrets so a stray key never renders in the UI. */
const SECRET_PATTERN = /\b(sk|key|token)-[A-Za-z0-9_-]{8,}\b/gi;

export function redact(text: string): string {
  return text.replace(SECRET_PATTERN, "[redacted]");
}

function isDomainError(value: unknown): value is DomainError {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate["code"] === "string" && typeof candidate["message"] === "string"
  );
}

export function toDomainError(error: unknown): DomainError {
  if (isDomainError(error)) {
    return { code: error.code, message: redact(error.message) };
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return { code: "ipc", message: redact(error) };
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return { code: "ipc", message: redact(error.message) };
  }
  return FALLBACK;
}
