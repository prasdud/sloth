import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { AiEvent, Annotation, ChatRequest, NewComment, Prompts } from "../lib/ipc";
import { ReviewPanel } from "./ReviewPanel";

const mocks = vi.hoisted(() => ({
  api: {
    annotationsList: vi.fn(),
    annotationsReplace: vi.fn(),
    annotationSetStatus: vi.fn(),
    settingsGet: vi.fn(),
    settingsSet: vi.fn(),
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
const BLOCK_ID = "0193a5c2-0000-7000-8000-00000000000b";

function doc(): string {
  return JSON.stringify({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1, blockId: "0193a5c2-0000-7000-8000-00000000000a" },
        content: [{ type: "text", text: "Draft" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: BLOCK_ID },
        content: [{ type: "text", text: "The 40% figure has no source." }],
      },
    ],
  });
}

function annotation(overrides: Partial<Annotation> = {}): Annotation {
  return {
    id: "a1",
    pageId: PAGE_ID,
    blockId: BLOCK_ID,
    kind: "comment",
    role: "needs_source",
    reason: "Existing note.",
    quote: "",
    prefix: "",
    suffix: "",
    status: "open",
    createdAt: "2026-12-05T00:00:00Z",
    updatedAt: "2026-12-05T00:00:00Z",
    ...overrides,
  };
}

const validLine = JSON.stringify({
  type: "comment",
  blockId: BLOCK_ID,
  role: "needs_source",
  quote: "The 40% figure",
  reason: "No attribution for this figure.",
});

const validComment: NewComment = {
  blockId: BLOCK_ID,
  role: "needs_source",
  reason: "No attribution for this figure.",
  quote: "The 40% figure",
  prefix: "",
  suffix: " has no source.",
};

function line(text: string): AiEvent {
  return { type: "line", line: text };
}

function findButton(root: ParentNode, label: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
}

function mountReview(onSelectComment?: (anchor: unknown) => void) {
  const onClose = vi.fn();
  const onHighlights = vi.fn();
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(
    () => (
      <ReviewPanel
        pageId={PAGE_ID}
        pageTitle="Draft"
        docJson={doc()}
        keyRevision={1}
        onClose={onClose}
        onHighlights={onHighlights}
        onSelectComment={onSelectComment}
      />
    ),
    root,
  );
  return {
    root,
    onClose,
    onHighlights,
    dispose: () => {
      dispose();
      root.remove();
    },
  };
}

async function clickRun(root: ParentNode) {
  const button = await vi.waitFor(() => {
    const candidate = Array.from(root.querySelectorAll("button")).find((entry) => {
      const label = entry.textContent?.trim();
      return label === "Run Review" || label === "Run again";
    });
    expect(candidate).toBeTruthy();
    expect(candidate?.disabled).toBe(false);
    return candidate!;
  });
  button.click();
}

async function confirmRerun(root: ParentNode) {
  const button = await vi.waitFor(() => {
    const candidate = findButton(root, "Replace comments");
    expect(candidate).toBeTruthy();
    return candidate!;
  });
  button.click();
}

describe("ReviewPanel run workflow", () => {
  let dispose: (() => void) | undefined;
  let existing: Annotation[] = [];

  beforeEach(() => {
    existing = [];
    mocks.api.annotationsList.mockReset();
    mocks.api.annotationsList.mockImplementation(async () => existing);
    mocks.api.annotationsReplace.mockReset();
    mocks.api.annotationsReplace.mockImplementation(
      async (_pageId: string, comments: NewComment[]) => {
        existing = comments.map((comment, index) =>
          annotation({
            id: `saved-${index + 1}`,
            blockId: comment.blockId,
            role: comment.role,
            reason: comment.reason,
            quote: comment.quote ?? "",
            prefix: comment.prefix ?? "",
            suffix: comment.suffix ?? "",
          }),
        );
        return existing;
      },
    );
    mocks.api.annotationSetStatus.mockReset();
    mocks.api.settingsGet.mockReset().mockResolvedValue("true");
    mocks.api.settingsSet.mockReset().mockResolvedValue(undefined);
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

  it("persists only the valid comment from a mix of valid and invalid lines", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const invalidLine = JSON.stringify({
      type: "comment",
      blockId: "missing-block",
      role: "needs_source",
      reason: "Points at a block that was never sent.",
    });
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(validLine));
        onEvent(line(invalidLine));
        await gate;
        onEvent({ type: "finished" });
      },
    );

    const view = mountReview();
    dispose = view.dispose;
    await clickRun(view.root);

    // The valid comment streams in before the stream finishes.
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("No attribution for this figure.");
    });
    expect(view.root.textContent).toContain("Reviewing…");
    expect(view.root.textContent).toContain("1 suggestion received");
    expect(mocks.api.annotationsReplace).not.toHaveBeenCalled();

    release();
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain(
        "Kept 1 comment and skipped 1 invalid line.",
      );
    });

    expect(mocks.api.annotationsReplace).toHaveBeenCalledTimes(1);
    expect(mocks.api.annotationsReplace).toHaveBeenCalledWith(PAGE_ID, [validComment]);
    expect(view.onHighlights).toHaveBeenCalledWith([
      {
        id: "saved-1",
        blockId: BLOCK_ID,
        quote: "The 40% figure",
        prefix: "",
        suffix: " has no source.",
      },
    ]);
    expect(view.root.textContent).toContain("skipped 1 invalid line.");
  });

  it("marks a stale quote unanchored and lets the card request scrolling", async () => {
    existing = [
      annotation({
        id: "a1",
        quote: "sentence that vanished",
        prefix: "",
        suffix: "",
        reason: "Still worth seeing.",
      }),
    ];
    const onSelect = vi.fn();
    const view = mountReview(onSelect);
    dispose = view.dispose;

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Still worth seeing.");
    });
    expect(view.root.textContent).toContain("Unanchored");
    expect(view.onHighlights).toHaveBeenCalledWith([
      {
        id: "a1",
        blockId: BLOCK_ID,
        quote: "sentence that vanished",
        prefix: "",
        suffix: "",
      },
    ]);

    const card = view.root.querySelector("article");
    expect(card).toBeTruthy();
    const select = Array.from(card?.querySelectorAll("button") ?? []).find((button) =>
      button.textContent?.includes("Still worth seeing."),
    );
    expect(select).toBeTruthy();
    select?.click();
    expect(onSelect).toHaveBeenCalledWith({
      id: "a1",
      blockId: BLOCK_ID,
      quote: "sentence that vanished",
      prefix: "",
      suffix: "",
    });
  });

  it("keeps existing comments on a failed stream and offers Retry", async () => {
    existing = [annotation({ id: "a1", reason: "Existing note." })];
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(validLine));
        onEvent({
          type: "failed",
          code: "provider",
          message: "The model is unavailable.",
        });
      },
    );

    const view = mountReview();
    dispose = view.dispose;
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Existing note.");
    });
    await clickRun(view.root);
    await confirmRerun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("The model is unavailable.");
    });

    expect(mocks.api.annotationsReplace).not.toHaveBeenCalled();
    expect(view.root.textContent).toContain("Existing note.");
    const retry = findButton(view.root, "Retry");
    expect(retry).toBeTruthy();
    expect(retry?.disabled).toBe(false);
  });

  it("reports no usable suggestions for all-invalid output without replacing comments", async () => {
    existing = [annotation({ id: "a1", reason: "Keep me." })];
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line("not json"));
        onEvent(
          line(
            JSON.stringify({
              type: "comment",
              blockId: "missing-block",
              role: "needs_source",
              reason: "Bad target.",
            }),
          ),
        );
        onEvent({ type: "finished" });
      },
    );

    const view = mountReview();
    dispose = view.dispose;
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Keep me.");
    });
    await clickRun(view.root);
    await confirmRerun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain(
        "No usable suggestions. Skipped 2 invalid lines.",
      );
    });

    expect(mocks.api.annotationsReplace).not.toHaveBeenCalled();
    expect(view.root.textContent).toContain("Keep me.");
  });

  it("keeps valid comments received before cancellation and notes it", async () => {
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(validLine));
        onEvent({ type: "cancelled" });
        onEvent({ type: "finished" });
      },
    );

    const view = mountReview();
    dispose = view.dispose;
    await clickRun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain(
        "Cancelled. Kept 1 comment received so far.",
      );
    });

    expect(mocks.api.annotationsReplace).toHaveBeenCalledTimes(1);
    expect(mocks.api.annotationsReplace).toHaveBeenCalledWith(PAGE_ID, [validComment]);
    expect(view.onHighlights).toHaveBeenCalledWith([
      {
        id: "saved-1",
        blockId: BLOCK_ID,
        quote: "The 40% figure",
        prefix: "",
        suffix: " has no source.",
      },
    ]);
  });

  it("adds no comments when cancelled before any valid comment arrives", async () => {
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent({ type: "cancelled" });
      },
    );

    const view = mountReview();
    dispose = view.dispose;
    await clickRun(view.root);

    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Cancelled. No comments were added.");
    });

    expect(mocks.api.annotationsReplace).not.toHaveBeenCalled();
  });

  it("shows Loading… instead of a false empty state while annotations load", async () => {
    let release!: (value: Annotation[]) => void;
    const gate = new Promise<Annotation[]>((resolve) => {
      release = resolve;
    });
    mocks.api.annotationsList.mockImplementationOnce(() => gate);
    const view = mountReview();
    dispose = view.dispose;
    expect(view.root.textContent).toContain("Loading…");
    expect(view.root.textContent).not.toContain("No open comments");
    release([annotation({ id: "a1", reason: "Loaded note." })]);
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Loaded note.");
    });
    expect(view.root.textContent).not.toContain("Loading…");
  });

  it("asks before replacing open comments using the shared dialog", async () => {
    existing = [annotation({ id: "a1", reason: "Existing note." })];
    const confirmSpy = vi.spyOn(window, "confirm");
    mocks.ai.stream.mockImplementationOnce(
      async (_request: ChatRequest, onEvent: (event: AiEvent) => void) => {
        onEvent({ type: "started" });
        onEvent(line(validLine));
        onEvent({ type: "finished" });
      },
    );
    const view = mountReview();
    dispose = view.dispose;
    await vi.waitFor(() => {
      expect(view.root.textContent).toContain("Existing note.");
    });
    const runAgain = await vi.waitFor(() => {
      const candidate = findButton(view.root, "Run again");
      expect(candidate).toBeTruthy();
      return candidate!;
    });
    runAgain.click();
    await vi.waitFor(() => {
      expect(view.root.querySelector('[role="dialog"]')).toBeTruthy();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(mocks.ai.stream).not.toHaveBeenCalled();
    await confirmRerun(view.root);
    await vi.waitFor(() => {
      expect(mocks.api.annotationsReplace).toHaveBeenCalledTimes(1);
    });
    confirmSpy.mockRestore();
  });
});
