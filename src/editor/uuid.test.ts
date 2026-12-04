import { describe, expect, it } from "vitest";

import { isUuidV7, uuidv7 } from "./uuid";

describe("uuidv7", () => {
  it("produces a valid v7 id", () => {
    const id = uuidv7();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(isUuidV7(id)).toBe(true);
  });

  it("is time-ordered for increasing timestamps", () => {
    const earlier = uuidv7(1_700_000_000_000);
    const later = uuidv7(1_700_000_001_000);
    expect(earlier < later).toBe(true);
  });

  it("does not collide across a burst", () => {
    const ids = new Set(Array.from({ length: 2000 }, () => uuidv7()));
    expect(ids.size).toBe(2000);
  });

  it("rejects non-v7 values", () => {
    expect(isUuidV7("")).toBe(false);
    expect(isUuidV7("not-a-uuid")).toBe(false);
    expect(isUuidV7("0193a5c2-0000-4000-8000-000000000001")).toBe(false);
    expect(isUuidV7(null)).toBe(false);
  });
});
