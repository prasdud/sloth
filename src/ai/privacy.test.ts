import { describe, expect, it, vi } from "vitest";

import {
  AI_NOTICE_SEEN_KEY,
  createAiNoticeGate,
  isAiNoticeSeen,
  providerLabel,
} from "./privacy";

function makeClient(stored: string | null = null) {
  return {
    settingsGet: vi.fn(async () => stored),
    settingsSet: vi.fn(async () => undefined),
  };
}

describe("AI privacy notice helpers", () => {
  it("treats only the persisted true value as seen", () => {
    expect(isAiNoticeSeen("true")).toBe(true);
    expect(isAiNoticeSeen("false")).toBe(false);
    expect(isAiNoticeSeen("")).toBe(false);
    expect(isAiNoticeSeen(null)).toBe(false);
  });

  it("formats the provider id for display", () => {
    expect(providerLabel("deepseek")).toBe("DeepSeek");
    expect(providerLabel("DeepSeek")).toBe("DeepSeek");
    expect(providerLabel("")).toBe("the configured provider");
  });
});

describe("AI privacy notice gate", () => {
  it("lets runs proceed immediately once the notice was seen", async () => {
    const client = makeClient("true");
    const gate = createAiNoticeGate(client);

    await expect(gate.ensure()).resolves.toBe(true);
    expect(gate.open()).toBe(false);
    expect(client.settingsSet).not.toHaveBeenCalled();
  });

  it("opens the notice first and continues only after confirmation persists it", async () => {
    const client = makeClient(null);
    const gate = createAiNoticeGate(client);

    const decision = gate.ensure();
    await vi.waitFor(() => expect(gate.open()).toBe(true));
    expect(client.settingsSet).not.toHaveBeenCalled();

    await gate.confirm();
    expect(client.settingsSet).toHaveBeenCalledWith(AI_NOTICE_SEEN_KEY, "true");
    expect(gate.open()).toBe(false);
    await expect(decision).resolves.toBe(true);
  });

  it("cancelling resolves negatively without persisting or running", async () => {
    const client = makeClient(null);
    const gate = createAiNoticeGate(client);

    const decision = gate.ensure();
    await vi.waitFor(() => expect(gate.open()).toBe(true));

    gate.cancel();
    expect(gate.open()).toBe(false);
    expect(client.settingsSet).not.toHaveBeenCalled();
    await expect(decision).resolves.toBe(false);
  });

  it("shows the notice when the setting cannot be read", async () => {
    const client = makeClient(null);
    client.settingsGet.mockRejectedValueOnce(new Error("database unavailable"));
    const gate = createAiNoticeGate(client);

    const decision = gate.ensure();
    await vi.waitFor(() => expect(gate.open()).toBe(true));
    gate.cancel();
    await expect(decision).resolves.toBe(false);
  });

  it("still continues after confirmation if persisting the flag fails", async () => {
    const client = makeClient(null);
    client.settingsSet.mockRejectedValueOnce(new Error("disk full"));
    const gate = createAiNoticeGate(client);

    const decision = gate.ensure();
    await vi.waitFor(() => expect(gate.open()).toBe(true));
    await gate.confirm();

    await expect(decision).resolves.toBe(true);
  });

  it("ignores a second ensure while a decision is pending", async () => {
    const client = makeClient(null);
    const gate = createAiNoticeGate(client);

    const first = gate.ensure();
    await vi.waitFor(() => expect(gate.open()).toBe(true));
    await expect(gate.ensure()).resolves.toBe(false);

    gate.cancel();
    await expect(first).resolves.toBe(false);
  });
});
