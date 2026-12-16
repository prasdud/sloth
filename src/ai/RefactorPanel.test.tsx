import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import { isUuidV7 } from "../editor/uuid";
import type { AiEvent, ChatRequest, Prompts } from "../lib/ipc";
import { RefactorPanel } from "./RefactorPanel";

const mocks = vi.hoisted(() => ({
  api: {
    cutsList: vi.fn(),
    annotationsList: vi.fn(),
    annotationsReplace: vi.fn(),
    settingsGet: vi.fn(),
    settingsSet: vi.fn(),
    versionCreate: vi.fn(),
    cutsCreate: vi.fn(),
    flagsReplace: vi.fn(),
    annotationsReanchor: vi.fn(),
    cutRestore: vi.fn(),
    cutsExport: vi.fn(),
  },
  ai: {
    stream: vi.fn(),
    cancel: vi.fn(),
    prompts: vi.fn(),
    keyStatus: vi.fn(),
    settings: vi.fn(),
  },
}));

vi.mock("../lib/ipc", () => ({ api: mocks.api, ai: mocks.ai }));

const PAGE_ID = "page-1";
const ids = {
  a: "0193a5c2-0000-7000-8000-00000000000a",
  b: "0193a5c2-0000-7000-8000-00000000000b",
};

function doc(): string {
  return JSON.stringify({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { blockId: ids.a },
        content: [{ type: "text", text: "first paragraph" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: ids.b },
        content: [{ type: "text", text: "second paragraph" }],
      },
    ],
  });
}

function line(value: string): AiEvent {
  return { type: "line", line: value };
}

function findButton(root: ParentNode, label: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
}

function mountRefactor(docJson: string = doc()) {
  const onClose = vi.fn();
  const onApply = vi.fn(async () => true);
  const onInsertBlock = vi.fn();
  const onFlagBlocks = vi.fn();
  const onScrollToBlock = vi.fn();
  const labelActions = {
    accept: vi.fn(),
    reject: vi.fn(),
    edit: vi.fn(),
  };
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(
    () => (
      <RefactorPanel
        pageId={PAGE_ID}
        pageTitle="Draft"
        docJson={docJson}
        keyRevision={1}
        onClose={onClose}
        onApply={onApply}
        onInsertBlock={onInsertBlock}
        onFlagBlocks={onFlagBlocks}
        onScrollToBlock={onScrollToBlock}
        labelActions={labelActions}
      />
    ),
    root,
  );
  return {
    root,
    dispose: () => {
      dispose();
      root.remove();
    },
  };
}

async function clickRun(root: ParentNode) {
  const button = await vi.waitFor(() => {
    const candidate = findButton(root, "Run Refactor");
    expect(candidate).toBeTruthy();
    expect(candidate?.disabled).toBe(false);
    return candidate!;
  });
  button.click();
}

const unit = (id: string, index = 0) => `${id}:${index}`;
const outline = {
  type: "outline",
  items: [
    { kind: "label", text: "Opening", level: 2 },
    { kind: "paragraph", unitIds: [unit(ids.a)] },
    { kind: "paragraph", unitIds: [unit(ids.b)] },
  ],
};
const cuts = { type: "cuts", unitIds: [] };
const flag = {
  type: "flag",
  unitId: unit(ids.b),
  role: "tangent",
  reason: "Wanders off topic.",
};

describe("RefactorPanel run workflow", () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    mocks.api.cutsList.mockReset().mockResolvedValue([]);
    mocks.api.annotationsList.mockReset().mockResolvedValue([]);
    mocks.api.annotationsReplace.mockReset();
    mocks.api.settingsGet.mockReset().mockResolvedValue("true");
    mocks.api.settingsSet.mockReset().mockResolvedValue(undefined);
    mocks.api.versionCreate.mockReset().mockResolvedValue({ id: "version-1" });
    mocks.api.cutsCreate.mockReset().mockResolvedValue([]);
    mocks.api.flagsReplace.mockReset().mockResolvedValue([]);
    mocks.api.annotationsReanchor.mockReset().mockResolvedValue([]);
    mocks.api.cutRestore.mockReset();
    mocks.api.cutsExport.mockReset();
    mocks.ai.stream.mockReset();
    mocks.ai.cancel.mockReset().mockResolvedValue(undefined);
    const prompts: Prompts = {
      review: { text: "Review prompt", isDefault: true },
      refactor: { text: "Refactor prompt", isDefault: true },
    };
    mocks.ai.prompts.mockReset().mockResolvedValue(prompts);
    mocks.ai.keyStatus.mockReset().mockResolvedValue({ configured: true });
    mocks.ai.settings.mockReset().mockResolvedValue({
      provider: "deepseek",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-chat",
      keyConfigured: true,
    });
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  it("shows a valid streamed plan preview without applying it", async () => {
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(JSON.stringify(flag)));
        onEvent(line(JSON.stringify(outline)));
        onEvent(line(JSON.stringify(cuts)));
        onEvent({ type: "finished" });
      },
    );

    const view = mountRefactor();
    dispose = view.dispose;
    await clickRun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Plan ready: 2 segments kept, 0 cut.");
    });

    expect(view.root.textContent).toContain("Proposed outline");
    expect(view.root.textContent).toContain("Opening");
    expect(view.root.textContent).toContain("AI label");
    expect(view.root.textContent).toContain("Flags (1)");
    expect(findButton(view.root, "Apply plan")).toBeTruthy();
    expect(mocks.api.cutsCreate).not.toHaveBeenCalled();
    expect(mocks.api.flagsReplace).not.toHaveBeenCalled();
  });

  it("shows the incomplete-plan summary and no plan for truncated output", async () => {
    const truncatedCuts = `{"type":"cuts","unitIds":["${unit(ids.b)}"`;
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(JSON.stringify(flag)));
        onEvent(
          line(
            JSON.stringify({
              type: "outline",
              items: [{ kind: "paragraph", unitIds: [unit(ids.a)] }],
            }),
          ),
        );
        onEvent(line(truncatedCuts));
        onEvent({ type: "finished" });
      },
    );

    const view = mountRefactor();
    dispose = view.dispose;
    await clickRun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain(
        "The model returned an incomplete plan. Run Refactor again.",
      );
    });

    expect(view.root.textContent).not.toContain("Proposed outline");
    expect(findButton(view.root, "Apply plan")).toBeUndefined();
    expect(view.root.textContent).not.toContain("Plan ready");
    expect(view.root.textContent).toContain("no cuts line");
    expect(view.root.textContent).toContain("not valid JSON");
  });

  it("discards a partial plan when cancelled", async () => {
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(JSON.stringify(flag)));
        onEvent(line(JSON.stringify(outline)));
        onEvent({ type: "cancelled" });
      },
    );

    const view = mountRefactor();
    dispose = view.dispose;
    await clickRun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Cancelled. Nothing changed.");
    });

    expect(view.root.textContent).not.toContain("Proposed outline");
    expect(findButton(view.root, "Apply plan")).toBeUndefined();
    expect(view.root.textContent).not.toContain("Plan ready");
    expect(mocks.api.cutsCreate).not.toHaveBeenCalled();
    expect(mocks.api.flagsReplace).not.toHaveBeenCalled();
  });

  it("snapshots as ai_apply and links cuts to that snapshot on apply", async () => {
    const keptOnly = {
      type: "outline",
      items: [{ kind: "paragraph", unitIds: [unit(ids.a)] }],
    };
    const cutOne = { type: "cuts", unitIds: [unit(ids.b)] };
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(JSON.stringify(keptOnly)));
        onEvent(line(JSON.stringify(cutOne)));
        onEvent({ type: "finished" });
      },
    );

    const view = mountRefactor();
    dispose = view.dispose;
    await clickRun(view.root);

    const applyButton = await vi.waitFor(() => {
      const candidate = findButton(view.root, "Apply plan");
      expect(candidate).toBeTruthy();
      expect(candidate?.disabled).toBe(false);
      return candidate!;
    });
    applyButton.click();

    await vi.waitFor(() => {
      expect(mocks.api.cutsCreate).toHaveBeenCalled();
    });
    expect(mocks.api.versionCreate).toHaveBeenCalledWith(PAGE_ID, "ai_apply");
    expect(mocks.api.cutsCreate).toHaveBeenCalledWith(
      PAGE_ID,
      expect.any(Array),
      "version-1",
    );
    const cutBlocks = mocks.api.cutsCreate.mock.calls[0]?.[1] as string[];
    expect(cutBlocks).toHaveLength(1);
    expect(cutBlocks[0]).toContain(ids.b);
  });

  it("shows the stream error and Retry when the provider fails", async () => {
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(JSON.stringify(outline)));
        onEvent({
          type: "failed",
          code: "provider",
          message: "The provider timed out.",
        });
      },
    );

    const view = mountRefactor();
    dispose = view.dispose;
    await clickRun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("The provider timed out.");
    });

    const retry = findButton(view.root, "Retry");
    expect(retry).toBeTruthy();
    expect(retry?.disabled).toBe(false);
    expect(view.root.textContent).not.toContain("The model returned an incomplete plan.");
    expect(view.root.textContent).not.toContain("Proposed outline");
    expect(findButton(view.root, "Apply plan")).toBeUndefined();
  });
  it("re-anchors comments on moved sentences and maps flags after apply", async () => {
    const splitDoc = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: ids.a },
          content: [{ type: "text", text: "First sentence. Second sentence." }],
        },
      ],
    });
    mocks.api.annotationsList.mockResolvedValue([
      {
        id: "comment-1",
        pageId: PAGE_ID,
        blockId: ids.a,
        kind: "comment",
        role: "weak_claim",
        reason: "Check this.",
        quote: "Second sentence.",
        prefix: "First sentence. ",
        suffix: "",
        status: "open",
        createdAt: "2026-12-05T00:00:00Z",
        updatedAt: "2026-12-05T00:00:00Z",
      },
    ]);
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(
          line(
            JSON.stringify({
              type: "outline",
              items: [
                { kind: "paragraph", unitIds: [unit(ids.a, 1)] },
                { kind: "paragraph", unitIds: [unit(ids.a, 0)] },
              ],
            }),
          ),
        );
        onEvent(line(JSON.stringify({ type: "cuts", unitIds: [] })));
        onEvent(
          line(
            JSON.stringify({
              type: "flag",
              unitId: unit(ids.a, 0),
              role: "core_thesis",
              reason: "Opening claim.",
            }),
          ),
        );
        onEvent({ type: "finished" });
      },
    );

    const view = mountRefactor(splitDoc);
    dispose = view.dispose;
    await clickRun(view.root);
    const applyButton = await vi.waitFor(() => {
      const candidate = findButton(view.root, "Apply plan");
      expect(candidate).toBeTruthy();
      return candidate!;
    });
    applyButton.click();

    await vi.waitFor(() => {
      expect(mocks.api.annotationsReanchor).toHaveBeenCalled();
    });
    const updates = mocks.api.annotationsReanchor.mock.calls[0]?.[1];
    expect(updates).toHaveLength(1);
    expect(updates?.[0]).toMatchObject({ id: "comment-1", blockId: ids.a });
    const flagCall = mocks.api.flagsReplace.mock.calls[0];
    expect(flagCall?.[0]).toBe(PAGE_ID);
    const flags = flagCall?.[1] as Array<Record<string, unknown>>;
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      role: "core_thesis",
      reason: "Opening claim.",
    });
    expect(flags[0]?.blockId).not.toBe(ids.a);
    expect(isUuidV7(flags[0]?.blockId)).toBe(true);
  });

  it("shows an initial empty state and Loading… while cuts load", async () => {
    let release!: (value: unknown[]) => void;
    const gate = new Promise<unknown[]>((resolve) => {
      release = resolve;
    });
    mocks.api.cutsList.mockImplementationOnce(() => gate);
    const view = mountRefactor();
    dispose = view.dispose;
    expect(view.root.textContent).toContain("Preview a refactor");
    expect(view.root.textContent).toContain("never writes prose");
    expect(view.root.textContent).toContain("Loading…");
    expect(view.root.textContent).not.toContain("Nothing cut yet.");
    release([]);
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Nothing cut yet.");
    });
    expect(view.root.textContent).not.toContain("Loading…");
  });

  it("lets cut items expand to full text and colours flags by role", async () => {
    const longTail = "second paragraph ".repeat(20).trim();
    const longDoc = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: ids.a },
          content: [{ type: "text", text: "first paragraph" }],
        },
        {
          type: "paragraph",
          attrs: { blockId: ids.b },
          content: [{ type: "text", text: longTail }],
        },
      ],
    });
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(JSON.stringify(flag)));
        onEvent(
          line(
            JSON.stringify({
              type: "outline",
              items: [{ kind: "paragraph", unitIds: [unit(ids.a)] }],
            }),
          ),
        );
        onEvent(line(JSON.stringify({ type: "cuts", unitIds: [unit(ids.b)] })));
        onEvent({ type: "finished" });
      },
    );
    const view = mountRefactor(longDoc);
    dispose = view.dispose;
    await clickRun(view.root);
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("To cut (1)");
    });
    const cutDetails = Array.from(view.root.querySelectorAll("details")).find((details) =>
      details.querySelector("summary")?.textContent?.includes("second paragraph"),
    );
    expect(cutDetails).toBeTruthy();
    expect(cutDetails?.textContent).toContain(longTail);
    expect(cutDetails?.querySelector("summary")?.textContent?.length).toBeLessThan(
      longTail.length,
    );
    const tangent = Array.from(view.root.querySelectorAll("p")).find((element) =>
      element.textContent?.includes("Tangent:"),
    );
    expect(tangent?.className).toContain("border-ink-muted");
    expect(tangent?.textContent).not.toContain(
      "second paragraph second paragraph second paragraph second paragraph second paragraph second paragraph second paragraph second paragraph second paragraph second paragraph second paragraph",
    );
  });
});
