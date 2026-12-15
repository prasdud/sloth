import { describe, expect, it } from "vitest";

import { baseUrlError, promptError } from "./validation";

describe("baseUrlError", () => {
  it("accepts https URLs", () => {
    expect(baseUrlError("https://api.deepseek.com")).toBeNull();
    expect(baseUrlError("https://example.com:8443/v1")).toBeNull();
    expect(baseUrlError("  https://example.com/v1  ")).toBeNull();
  });

  it("accepts http only for localhost and 127.0.0.1", () => {
    expect(baseUrlError("http://localhost")).toBeNull();
    expect(baseUrlError("http://localhost:8080/v1")).toBeNull();
    expect(baseUrlError("http://127.0.0.1:11434/v1")).toBeNull();
    expect(baseUrlError("http://example.com")).not.toBeNull();
    expect(baseUrlError("http://localhost.example.com")).not.toBeNull();
  });

  it("rejects empty, malformed, and non-web URLs", () => {
    expect(baseUrlError("")).not.toBeNull();
    expect(baseUrlError("   ")).not.toBeNull();
    expect(baseUrlError("api.deepseek.com")).not.toBeNull();
    expect(baseUrlError("https://")).not.toBeNull();
    expect(baseUrlError("https:example.com")).not.toBeNull();
    expect(baseUrlError("ftp://example.com")).not.toBeNull();
    expect(baseUrlError("https://exa mple.com")).not.toBeNull();
  });
});

describe("promptError", () => {
  it("rejects empty and whitespace-only prompts", () => {
    expect(promptError("")).not.toBeNull();
    expect(promptError(" \n\t ")).not.toBeNull();
  });

  it("accepts non-empty prompt text", () => {
    expect(promptError("Review the draft.")).toBeNull();
  });
});
