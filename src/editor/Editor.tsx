import { Editor as TiptapEditor } from "@tiptap/core";
import { DragHandle } from "@tiptap/extension-drag-handle";
import {
  createEffect,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js";

import { ensureBlockIds } from "./blockId";
import {
  findAnchorRange,
  findBlockPosition,
  setCommentHighlights,
} from "./commentHighlights";
import { setFlagMarks, type FlagRoles } from "./flagMarks";
import { acceptLabel, editLabel, rejectLabel } from "./labels";
import { setFocusMode } from "./focusMode";
import { buildExtensions, serializeMarkdown } from "./schema";
import { filterCommands, type SlashCommand } from "./slashCommands";
import type { CommentAnchor } from "../lib/anchors";
import { isImeComposing } from "../lib/keyboard";

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };

interface SlashState {
  top: number;
  left: number;
  query: string;
  from: number;
}

export interface EditorApi {
  apply: (docJson: string) => void;
  insertBlock: (blockJson: string) => void;
  labels: {
    accept: (blockId: string) => void;
    reject: (blockId: string) => void;
    edit: (blockId: string, text: string) => void;
  };
  scrollTo: (blockId: string) => void;
  scrollToComment: (anchor: CommentAnchor) => void;
}

export interface EditorProps {
  pageId: string;
  docJson: string;
  readOnly: boolean;
  focusMode: boolean;
  reloadToken: number;
  commentAnchors: CommentAnchor[];
  activeCommentId: string | null;
  flagBlocks: FlagRoles;
  onChange: (docJson: string, markdown: string) => void;
  onReady?: (api: EditorApi) => void;
}

export function Editor(props: EditorProps) {
  let mount!: HTMLDivElement;
  let instance: TiptapEditor | undefined;
  let lastPageId: string | null = null;
  let lastReloadToken = props.reloadToken;

  const [slash, setSlash] = createSignal<SlashState | null>(null);
  const [slashIndex, setSlashIndex] = createSignal(0);
  const [bubble, setBubble] = createSignal<{ top: number; left: number } | null>(null);
  const [linkOpen, setLinkOpen] = createSignal(false);
  const [selectionTick, setSelectionTick] = createSignal(0);

  const commands = () => filterCommands(slash()?.query ?? "");

  const emit = (editor: TiptapEditor) => {
    props.onChange(JSON.stringify(editor.getJSON()), serializeMarkdown(editor));
  };

  const detectSlash = (editor: TiptapEditor) => {
    const { $from, empty } = editor.state.selection;
    if (!empty || $from.parent.type.name !== "paragraph") {
      setSlash(null);
      return;
    }

    const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
    const match = /^\/([^\s/]*)$/.exec(before);
    if (!match) {
      setSlash(null);
      return;
    }

    const coords = editor.view.coordsAtPos($from.pos);
    setSlash({
      top: coords.bottom + 4,
      left: coords.left,
      query: match[1] ?? "",
      from: $from.pos - before.length,
    });
    setSlashIndex(0);
  };

  const updateBubble = (editor: TiptapEditor) => {
    setSelectionTick((tick) => tick + 1);
    const { empty, from, to } = editor.state.selection;
    if (empty) {
      setBubble(null);
      setLinkOpen(false);
      return;
    }

    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    setBubble({ top: start.top - 46, left: (start.left + end.left) / 2 });
  };

  const applyCommand = (command: SlashCommand) => {
    const editor = instance;
    const current = slash();
    if (!editor || !current) return;

    editor
      .chain()
      .focus()
      .deleteRange({ from: current.from, to: editor.state.selection.from })
      .run();
    command.run(editor);
    setSlash(null);
  };

  const handleKeyDown = (event: KeyboardEvent): boolean => {
    if (isImeComposing(event)) return false;
    const open = slash();
    if (!open) return false;

    if (event.key === "Escape") {
      event.preventDefault();
      setSlash(null);
      return true;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setSlashIndex((current) =>
        Math.max(0, Math.min(current + delta, commands().length - 1)),
      );
      return true;
    }
    if (event.key === "Enter") {
      const selected = commands()[slashIndex()];
      if (selected) {
        event.preventDefault();
        applyCommand(selected);
        return true;
      }
    }

    return false;
  };

  onMount(() => {
    instance = new TiptapEditor({
      element: mount,
      extensions: [
        ...buildExtensions(),
        DragHandle.configure({
          render: () => {
            const handle = document.createElement("button");
            handle.type = "button";
            handle.className = "drag-handle";
            handle.setAttribute("aria-label", "Drag block");
            handle.textContent = "⠿";
            return handle;
          },
        }),
      ],
      content: ensureBlockIds(parseDoc(props.docJson)),
      editable: !props.readOnly,
      editorProps: {
        attributes: { class: "sloth-prose", spellcheck: "true" },
        handleKeyDown: (_view, event) => handleKeyDown(event),
        // Plain text by default. ⇧⌘V pastes as Markdown; pasted HTML is
        // filtered through the schema, so unknown tags and attributes are
        // dropped rather than injected into the document.
        handlePaste: (_view, event) => {
          const modifiers = event as ClipboardEvent & {
            metaKey?: boolean;
            ctrlKey?: boolean;
            shiftKey?: boolean;
          };
          const withModifier = modifiers.metaKey || modifiers.ctrlKey;
          if (!withModifier || !modifiers.shiftKey) return false;

          const text = event.clipboardData?.getData("text/plain");
          if (!text) return false;

          event.preventDefault();
          instance
            ?.chain()
            .focus()
            .insertContent(text, { contentType: "markdown" })
            .run();
          return true;
        },
      },
      onUpdate: ({ editor }) => {
        emit(editor);
        detectSlash(editor);
      },
      onSelectionUpdate: ({ editor }) => {
        updateBubble(editor);
        detectSlash(editor);
      },
      onBlur: () => {
        setBubble(null);
        setSlash(null);
        setLinkOpen(false);
      },
    });

    lastPageId = props.pageId;
    if (props.focusMode) setFocusMode(instance, true);

    props.onReady?.({
      apply: (docJson) => {
        instance?.commands.setContent(parseDoc(docJson));
      },
      insertBlock: (blockJson) => {
        if (!instance) return;
        try {
          const node: unknown = JSON.parse(blockJson);
          instance
            .chain()
            .focus()
            .insertContentAt(instance.state.doc.content.size, node as never)
            .run();
        } catch {
          // A malformed cut block stays in the pile; nothing is inserted.
        }
      },
      labels: {
        accept: (blockId) => {
          if (instance) acceptLabel(instance, blockId);
        },
        reject: (blockId) => {
          if (instance) rejectLabel(instance, blockId);
        },
        edit: (blockId, text) => {
          if (instance) editLabel(instance, blockId, text);
        },
      },
      scrollTo: (blockId) => {
        if (!instance) return;
        const target = findBlockPosition(instance.state.doc, blockId);
        if (target === null) return;

        instance
          .chain()
          .focus()
          .command(({ tr }) => {
            tr.setSelection(
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (instance as any).state.selection.constructor.near(tr.doc.resolve(target)),
            );
            tr.scrollIntoView();
            return true;
          })
          .run();
      },
      scrollToComment: (anchor) => {
        if (!instance) return;
        const view = instance.view;
        const range = findAnchorRange(instance.state.doc, anchor);
        if (range) {
          if (range.wholeBlock) {
            const element = view.nodeDOM(range.from);
            if (element instanceof HTMLElement) {
              element.scrollIntoView({ block: "center" });
              return;
            }
          }
          const clamped = Math.max(
            0,
            Math.min(range.from, instance.state.doc.content.size),
          );
          const dom = view.domAtPos(clamped);
          const element =
            dom.node.nodeType === 3
              ? (dom.node.parentElement ?? null)
              : (dom.node as HTMLElement | null);
          element?.scrollIntoView({ block: "center" });
          return;
        }
        const blockPos = findBlockPosition(instance.state.doc, anchor.blockId);
        if (blockPos === null) return;
        const element = view.nodeDOM(blockPos);
        if (element instanceof HTMLElement) element.scrollIntoView({ block: "center" });
      },
    });
  });

  createEffect(() => {
    const pageId = props.pageId;
    if (!instance || pageId === lastPageId) return;
    lastPageId = pageId;

    untrack(() => {
      instance?.commands.setContent(ensureBlockIds(parseDoc(props.docJson)), {
        emitUpdate: false,
      });
      setSlash(null);
      setBubble(null);
      setLinkOpen(false);
    });
  });

  createEffect(() => {
    const token = props.reloadToken;
    if (!instance || token === lastReloadToken) return;
    lastReloadToken = token;

    untrack(() => {
      instance?.commands.setContent(ensureBlockIds(parseDoc(props.docJson)), {
        emitUpdate: false,
      });
    });
  });

  createEffect(() => {
    const readOnly = props.readOnly;
    instance?.setEditable(!readOnly);
  });

  createEffect(() => {
    const enabled = props.focusMode;
    if (instance) setFocusMode(instance, enabled);
  });

  createEffect(() => {
    const anchors = props.commentAnchors;
    const activeId = props.activeCommentId;
    if (instance) setCommentHighlights(instance, anchors, activeId);
  });

  createEffect(() => {
    const marks = props.flagBlocks;
    if (instance) setFlagMarks(instance, marks);
  });

  onCleanup(() => {
    instance?.destroy();
    instance = undefined;
  });

  const markActive = (mark: string) => {
    // Read the tick so class lists update when the selection moves.
    selectionTick();
    return instance?.isActive(mark) ?? false;
  };

  return (
    <div class="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={(element) => {
          mount = element;
        }}
        class="min-h-0 flex-1 overflow-y-auto px-10 pb-24 pt-6"
        classList={{ "focus-mode": props.focusMode }}
      />

      <Show when={bubble()}>
        {(position) => (
          <div
            class="fixed z-30 flex items-center gap-0.5 rounded-md border border-line bg-surface px-1 py-0.5 shadow-lg"
            style={{
              top: `${position().top}px`,
              left: `${position().left}px`,
              transform: "translateX(-50%)",
            }}
            role="toolbar"
            aria-label="Text formatting"
          >
            <MarkButton
              label="B"
              title="Bold (⌘B)"
              active={markActive("bold")}
              onClick={() => instance?.chain().focus().toggleBold().run()}
            />
            <MarkButton
              label="I"
              title="Italic (⌘I)"
              active={markActive("italic")}
              onClick={() => instance?.chain().focus().toggleItalic().run()}
            />
            <MarkButton
              label="S"
              title="Strikethrough"
              active={markActive("strike")}
              onClick={() => instance?.chain().focus().toggleStrike().run()}
            />
            <MarkButton
              label="<>"
              title="Inline code"
              active={markActive("code")}
              onClick={() => instance?.chain().focus().toggleCode().run()}
            />
            <MarkButton
              label="Link"
              title="Link"
              active={markActive("link")}
              onClick={() => setLinkOpen((open) => !open)}
            />
          </div>
        )}
      </Show>

      <Show when={linkOpen() && bubble()}>
        <div
          class="fixed z-40 flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 shadow-lg"
          style={{
            top: `${(bubble()?.top ?? 0) - 38}px`,
            left: `${bubble()?.left ?? 0}px`,
            transform: "translateX(-50%)",
          }}
        >
          <input
            class="w-48 rounded border border-line bg-canvas px-1.5 py-0.5 text-xs outline-none"
            placeholder="https://…"
            value={instance?.getAttributes("link")["href"] ?? ""}
            onKeyDown={(event) => {
              if (isImeComposing(event)) return;
              if (event.key === "Enter") {
                event.preventDefault();
                const href = event.currentTarget.value.trim();
                if (href === "") {
                  instance?.chain().focus().unsetLink().run();
                } else {
                  instance?.chain().focus().setLink({ href }).run();
                }
                setLinkOpen(false);
              }
            }}
          />
          <button
            class="rounded px-1 text-[11px] text-ink-muted hover:text-ink"
            onClick={() => setLinkOpen(false)}
          >
            Done
          </button>
        </div>
      </Show>

      <Show when={slash()}>
        {(state) => (
          <div
            class="fixed z-40 w-56 overflow-hidden rounded-md border border-line bg-surface py-1 shadow-xl"
            style={{ top: `${state().top}px`, left: `${state().left}px` }}
            role="listbox"
            aria-label="Insert block"
          >
            <Show
              when={commands().length > 0}
              fallback={<p class="px-3 py-2 text-[11px] text-ink-muted">No match</p>}
            >
              <For each={commands()}>
                {(command, index) => (
                  <button
                    class="flex w-full items-baseline gap-2 px-3 py-1 text-left"
                    classList={{ "bg-line/60": index() === slashIndex() }}
                    role="option"
                    aria-selected={index() === slashIndex()}
                    onMouseEnter={() => setSlashIndex(index())}
                    onClick={() => applyCommand(command)}
                  >
                    <span class="text-xs">{command.label}</span>
                    <span class="truncate text-[10px] text-ink-muted">
                      {command.hint}
                    </span>
                  </button>
                )}
              </For>
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}

function MarkButton(props: {
  label: string;
  title: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      class="min-w-6 rounded px-1.5 py-0.5 text-[11px] font-medium"
      classList={{
        "bg-accent/20 text-ink": props.active,
        "text-ink-muted hover:bg-line/60 hover:text-ink": !props.active,
      }}
      title={props.title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

function parseDoc(docJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(docJson);
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to an empty document.
  }
  return EMPTY_DOC;
}
