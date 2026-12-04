import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { api } from "./ipc";

describe("ipc wrappers", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue({});
  });

  it("calls the exact command names the Rust layer registers", async () => {
    await api.appInfo();
    expect(invoke).toHaveBeenLastCalledWith("app_info");

    await api.libraryHealth();
    expect(invoke).toHaveBeenLastCalledWith("library_health");
  });

  it("returns the resolved payload untouched", async () => {
    const payload = {
      ok: true,
      libraryPath: "/tmp/lib",
      databasePath: "/tmp/lib/sloth-note.db",
      schemaVersion: 1,
      journalMode: "wal",
      message: null,
    };
    invoke.mockResolvedValue(payload);

    await expect(api.libraryHealth()).resolves.toEqual(payload);
  });

  it("rejects with the raw Rust error so callers can normalise it", async () => {
    invoke.mockRejectedValue({ code: "database", message: "disk I/O error" });

    await expect(api.libraryHealth()).rejects.toEqual({
      code: "database",
      message: "disk I/O error",
    });
  });
});
