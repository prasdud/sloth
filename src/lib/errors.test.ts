import { describe, expect, it } from "vitest";

import { redact, toDomainError } from "./errors";

describe("redact", () => {
  it("removes provider-shaped secrets", () => {
    expect(redact("failed with sk-abcdef1234567890")).toBe("failed with [redacted]");
    expect(redact("key-aaaaaaaaaaaa and token-bbbbbbbbbbbb")).toBe(
      "[redacted] and [redacted]",
    );
  });

  it("leaves ordinary text alone", () => {
    expect(redact("disk full at /Users/me/Documents/Sloth Note")).toBe(
      "disk full at /Users/me/Documents/Sloth Note",
    );
  });
});

describe("toDomainError", () => {
  it("passes through the Rust error shape and redacts its message", () => {
    expect(
      toDomainError({ code: "database", message: "boom sk-abcdef1234567890" }),
    ).toEqual({
      code: "database",
      message: "boom [redacted]",
    });
  });

  it("wraps a bare string from the IPC layer", () => {
    expect(toDomainError("library unavailable")).toEqual({
      code: "ipc",
      message: "library unavailable",
    });
  });

  it("wraps a thrown Error", () => {
    expect(toDomainError(new Error("offline"))).toEqual({
      code: "ipc",
      message: "offline",
    });
  });

  it("falls back for values with no usable message", () => {
    expect(toDomainError(null).code).toBe("unknown");
    expect(toDomainError({ code: "x" } as unknown).code).toBe("unknown");
    expect(toDomainError(new Error("   ")).code).toBe("unknown");
  });

  it("never returns a secret", () => {
    const result = toDomainError(new Error("bad key sk-0123456789abcdef"));
    expect(result.message).not.toContain("sk-0123456789abcdef");
  });
});
