import { createSignal } from "solid-js";

import { api, type Api } from "../lib/ipc";

export const AI_NOTICE_SEEN_KEY = "ai.notice_seen";
const AI_NOTICE_SEEN_VALUE = "true";

export function isAiNoticeSeen(stored: string | null): boolean {
  return stored === AI_NOTICE_SEEN_VALUE;
}

export function providerLabel(provider: string): string {
  const trimmed = provider.trim();
  if (trimmed.toLowerCase() === "deepseek") return "DeepSeek";
  return trimmed || "the configured provider";
}

type NoticeClient = Pick<Api, "settingsGet" | "settingsSet">;

/**
 * One-time consent for sending page text to the configured provider. The
 * first `ensure()` shows the notice and waits for a decision; confirming
 * persists `ai.notice_seen` for this library, and later runs proceed at once.
 */
export function createAiNoticeGate(client: NoticeClient = api) {
  const [open, setOpen] = createSignal(false);
  let pending: ((confirmed: boolean) => void) | null = null;
  let checking = false;

  const ensure = async (): Promise<boolean> => {
    if (pending || checking) return false;
    checking = true;
    let seen = false;
    try {
      seen = isAiNoticeSeen(await client.settingsGet(AI_NOTICE_SEEN_KEY));
    } catch {
      // If the setting cannot be read, `seen` stays false so the notice shows.
    } finally {
      checking = false;
    }
    if (seen) return true;
    if (pending) return false;
    return new Promise<boolean>((resolve) => {
      pending = resolve;
      setOpen(true);
    });
  };

  const confirm = async () => {
    const resolve = pending;
    pending = null;
    try {
      await client.settingsSet(AI_NOTICE_SEEN_KEY, AI_NOTICE_SEEN_VALUE);
    } catch {
      // Consent was explicit; if persisting fails, the notice shows again next time.
    }
    setOpen(false);
    resolve?.(true);
  };

  const cancel = () => {
    const resolve = pending;
    pending = null;
    setOpen(false);
    resolve?.(false);
  };

  return { open, ensure, confirm, cancel };
}
