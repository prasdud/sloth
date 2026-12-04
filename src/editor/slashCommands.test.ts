import { describe, expect, it } from "vitest";

import { filterCommands, SLASH_COMMANDS } from "./slashCommands";

describe("slash menu", () => {
  it("shows every command for an empty query", () => {
    expect(filterCommands("")).toHaveLength(SLASH_COMMANDS.length);
  });

  it("matches labels case-insensitively", () => {
    const results = filterCommands("HEAD");
    expect(results.map((command) => command.id)).toEqual(["h1", "h2", "h3"]);
  });

  it("matches keywords and symbols", () => {
    expect(filterCommands("ul").map((command) => command.id)).toContain("bullet");
    expect(filterCommands("```").map((command) => command.id)).toContain("code");
    expect(filterCommands("hr").map((command) => command.id)).toContain("divider");
  });

  it("returns nothing for nonsense", () => {
    expect(filterCommands("zzzz")).toEqual([]);
  });

  it("never offers a prose-generating command", () => {
    const ids = SLASH_COMMANDS.map((command) => command.id);
    expect(ids).not.toContain("ai");
    expect(ids).not.toContain("rewrite");
    expect(ids).not.toContain("improve");
  });
});
