const WEB_SCHEME = /^https?:\/\//i;

/** Validation message for the provider base URL, or null when it is valid. */
export function baseUrlError(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "Enter a base URL.";
  if (!WEB_SCHEME.test(trimmed)) {
    return "Enter a valid https:// URL (http:// is allowed only for localhost).";
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return "Enter a valid https:// URL (http:// is allowed only for localhost).";
  }

  const localHttp =
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.hostname.length === 0 || (url.protocol !== "https:" && !localHttp)) {
    return "Enter a valid https:// URL (http:// is allowed only for localhost).";
  }
  return null;
}

/** Validation message for a prompt draft, or null when it is non-empty. */
export function promptError(value: string): string | null {
  return value.trim().length === 0
    ? "Prompt cannot be empty. Reset to default to restore the shipped prompt."
    : null;
}
