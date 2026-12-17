import { Editor as TiptapEditor } from "@tiptap/core";
import { DragHandle } from "@tiptap/extension-drag-handle";
import type { Placement, VirtualElement } from "@floating-ui/dom";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js";
import { render } from "solid-js/web";

import { ensureBlockIds } from "./blockId";
import {
  findAnchorRange,
  findBlockPosition,
  setCommentHighlights,
} from "./commentHighlights";
import { setFlagMarks, type FlagRoles } from "./flagMarks";
import { acceptLabel, editLabel, rejectLabel } from "./labels";
import { setFocusMode } from "./focusMode";
import {
  attachFloating,
  caretRectFromCoords,
  createVirtualReference,
  isRectVisibleInContainer,
  nextSlashIndex,
  revealScrollTop,
  selectionRectFromCoords,
  type FloatingAttachment,
} from "./presentation";
import { buildExtensions, serializeMarkdown } from "./schema";
import { filterCommands, type SlashCommand } from "./slashCommands";
import type { CommentAnchor } from "../lib/anchors";
import { isImeComposing } from "../lib/keyboard";
import { Button } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };
const SCROLLBAR_IDLE_MS = 3000;
const MIN_THUMB_PX = 28;

interface SlashState {
  query: string;
  from: number;
  anchor: number;
}

const ZERO_COORDS = { left: 0, right: 0, top: 0, bottom: 0 };

function zeroRect(): DOMRect {
  return selectionRectFromCoords(ZERO_COORDS, ZERO_COORDS);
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
  let root: HTMLDivElement | undefined;
  let slashMenuEl: HTMLDivElement | undefined;
  let scrollbarEl: HTMLDivElement | undefined;
  let thumbEl: HTMLDivElement | undefined;
  let instance: TiptapEditor | undefined;
  let lastPageId: string | null = null;
  let lastReloadToken = props.reloadToken;

  let bubbleFloating: FloatingAttachment | undefined;
  let linkFloating: FloatingAttachment | undefined;
  let slashFloating: FloatingAttachment | undefined;
  let dragHandleEl: HTMLButtonElement | undefined;
  let disposeDragHandle: (() => void) | undefined;
  let dragHandleNodeActive = false;
  let pendingDragHide = false;
  let scrollbarTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollbarHovering = false;
  let dragCleanup: (() => void) | undefined;

  const [scrollbarVisible, setScrollbarVisible] = createSignal(false);
  const [scrollbarDragging, setScrollbarDragging] = createSignal(false);
  const [thumbTop, setThumbTop] = createSignal(0);
  const [thumbHeight, setThumbHeight] = createSignal(0);

  const clearScrollbarTimer = () => {
    if (scrollbarTimer !== undefined) {
      clearTimeout(scrollbarTimer);
      scrollbarTimer = undefined;
    }
  };

  const syncScrollbar = (): boolean => {
    const scroller = mount;
    const rail = scrollbarEl;
    if (!scroller || !rail) return false;
    const { scrollHeight, clientHeight, scrollTop } = scroller;
    const trackHeight = rail.clientHeight || clientHeight;
    if (scrollHeight <= clientHeight + 1 || trackHeight <= 0) {
      setThumbHeight(0);
      setThumbTop(0);
      setScrollbarVisible(false);
      clearScrollbarTimer();
      return false;
    }
    const nextHeight = Math.min(
      trackHeight,
      Math.max(MIN_THUMB_PX, Math.round(trackHeight * (clientHeight / scrollHeight))),
    );
    const maxScroll = Math.max(1, scrollHeight - clientHeight);
    const maxTop = Math.max(0, trackHeight - nextHeight);
    const nextTop = Math.min(
      maxTop,
      Math.max(0, Math.round((scrollTop / maxScroll) * maxTop)),
    );
    setThumbHeight(nextHeight);
    setThumbTop(nextTop);
    return true;
  };

  const scheduleScrollbarHide = () => {
    clearScrollbarTimer();
    if (scrollbarHovering || scrollbarDragging()) return;
    scrollbarTimer = setTimeout(() => {
      scrollbarTimer = undefined;
      if (!scrollbarHovering && !scrollbarDragging()) {
        setScrollbarVisible(false);
      }
    }, SCROLLBAR_IDLE_MS);
  };

  const wakeScrollbar = () => {
    if (!syncScrollbar()) return;
    setScrollbarVisible(true);
    scheduleScrollbarHide();
  };

  const onScrollbarPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const scroller = mount;
    const rail = scrollbarEl;
    const thumb = thumbEl;
    if (!scroller || !rail || !thumb) return;
    if (!syncScrollbar()) return;

    event.preventDefault();
    const trackHeight = rail.clientHeight || scroller.clientHeight;
    const currentThumbHeight = thumbHeight();
    const maxTop = Math.max(0, trackHeight - currentThumbHeight);
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (maxTop <= 0 || maxScroll <= 0) return;

    if (event.target !== thumb) {
      const rect = rail.getBoundingClientRect();
      const targetTop = Math.min(
        maxTop,
        Math.max(0, event.clientY - rect.top - currentThumbHeight / 2),
      );
      scroller.scrollTop = (targetTop / maxTop) * maxScroll;
      wakeScrollbar();
      return;
    }

    const startY = event.clientY;
    const startScrollTop = scroller.scrollTop;
    const scrollPerPixel = maxScroll / maxTop;

    clearScrollbarTimer();
    setScrollbarDragging(true);
    setScrollbarVisible(true);
    rail.setPointerCapture?.(event.pointerId);

    const onMove = (moveEvent: PointerEvent) => {
      scroller.scrollTop = startScrollTop + (moveEvent.clientY - startY) * scrollPerPixel;
      syncScrollbar();
    };
    const cleanup = () => {
      rail.removeEventListener("pointermove", onMove);
      rail.removeEventListener("pointerup", stop);
      rail.removeEventListener("pointercancel", stop);
      dragCleanup = undefined;
      setScrollbarDragging(false);
      scheduleScrollbarHide();
    };
    const stop = (upEvent: PointerEvent) => {
      rail.releasePointerCapture?.(upEvent.pointerId);
      cleanup();
    };

    dragCleanup?.();
    dragCleanup = cleanup;
    rail.addEventListener("pointermove", onMove);
    rail.addEventListener("pointerup", stop);
    rail.addEventListener("pointercancel", stop);
  };

  const hideDragHandle = () => {
    if (!dragHandleEl) return;
    if (dragHandleEl.dataset["dragging"] === "true") return;

    dragHandleEl.style.visibility = "hidden";
    dragHandleEl.style.pointerEvents = "none";

    if (!dragHandleNodeActive || pendingDragHide) return;
    pendingDragHide = true;
    queueMicrotask(() => {
      pendingDragHide = false;
      if (!instance || !dragHandleNodeActive) return;
      if (dragHandleEl?.dataset["dragging"] === "true") return;
      instance.view.dispatch(
        instance.state.tr.setMeta("hideDragHandle", true).setMeta("addToHistory", false),
      );
    });
  };

  const [slash, setSlash] = createSignal<SlashState | null>(null);
  const [slashIndex, setSlashIndex] = createSignal(0);
  const [bubble, setBubble] = createSignal(false);
  const [linkOpen, setLinkOpen] = createSignal(false);
  const [selectionTick, setSelectionTick] = createSignal(0);
  const [ready, setReady] = createSignal(false);
  const [bubblePlacement, setBubblePlacement] = createSignal<"top" | "bottom">("top");
  const [bubbleEl, setBubbleEl] = createSignal<HTMLDivElement | null>(null);
  const [linkEl, setLinkEl] = createSignal<HTMLDivElement | null>(null);
  const [slashEl, setSlashEl] = createSignal<HTMLDivElement | null>(null);

  const commands = () => filterCommands(slash()?.query ?? "");
  const slashOpen = createMemo(() => slash() !== null);

  const emit = (editor: TiptapEditor) => {
    props.onChange(JSON.stringify(editor.getJSON()), serializeMarkdown(editor));
  };

  const selectionRect = (editor: TiptapEditor): DOMRect | null => {
    const { empty, from, to } = editor.state.selection;
    if (empty) return null;

    try {
      const max = editor.state.doc.content.size;
      const start = editor.view.coordsAtPos(Math.max(0, Math.min(from, max)));
      const end = editor.view.coordsAtPos(Math.max(0, Math.min(to, max)));
      return selectionRectFromCoords(start, end);
    } catch {
      return null;
    }
  };

  const isSelectionVisible = (editor: TiptapEditor): boolean => {
    const rect = selectionRect(editor);
    if (!rect) return false;
    return isRectVisibleInContainer(rect, mount.getBoundingClientRect(), {
      width: window.innerWidth,
      height: window.innerHeight,
    });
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

    setSlash({
      query: match[1] ?? "",
      from: $from.pos - before.length,
      anchor: $from.pos,
    });
    setSlashIndex(0);
  };

  const updateBubble = (editor: TiptapEditor) => {
    setSelectionTick((tick) => tick + 1);
    const { empty } = editor.state.selection;
    if (empty) {
      setBubble(false);
      setLinkOpen(false);
      return;
    }
    setBubble(true);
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
      setSlashIndex((current) => nextSlashIndex(current, delta, commands().length));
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
          onNodeChange: ({ node }) => {
            dragHandleNodeActive = node !== null;
          },
          render: () => {
            const handle = document.createElement("button");
            handle.type = "button";
            handle.className = "drag-handle";
            handle.setAttribute("aria-label", "Drag block");
            handle.title = "Drag block";
            disposeDragHandle?.();
            disposeDragHandle = render(() => <Icon name="grip" size={16} />, handle);
            dragHandleEl = handle;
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
        syncScrollbar();
      },
      onSelectionUpdate: ({ editor }) => {
        updateBubble(editor);
        detectSlash(editor);
      },
      onBlur: ({ event }) => {
        const next = event.relatedTarget;
        if (next instanceof Node && root?.contains(next)) return;
        setBubble(false);
        setSlash(null);
        setLinkOpen(false);
        hideDragHandle();
      },
    });

    const onScroll = () => {
      hideDragHandle();
      wakeScrollbar();
    };
    const onResize = () => {
      hideDragHandle();
      syncScrollbar();
    };
    mount.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : undefined;
    resizeObserver?.observe(mount);
    syncScrollbar();
    onCleanup(() => {
      mount.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      resizeObserver?.disconnect();
    });

    lastPageId = props.pageId;
    if (props.focusMode) setFocusMode(instance, true);
    setReady(true);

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
      setBubble(false);
      setLinkOpen(false);
      hideDragHandle();
      setScrollbarVisible(false);
      clearScrollbarTimer();
      syncScrollbar();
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
      hideDragHandle();
      syncScrollbar();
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

  createEffect(() => {
    const isReady = ready();
    const open = bubble();
    const floating = bubbleEl();
    const editor = instance;
    if (!isReady || !open || !floating || !editor) {
      bubbleFloating?.destroy();
      bubbleFloating = undefined;
      return;
    }

    const reference: VirtualElement = createVirtualReference(
      () => selectionRect(editor) ?? zeroRect(),
      editor.view.dom,
    );
    const attachment = attachFloating({
      reference,
      floating,
      placement: "top",
      fallbackPlacements: ["bottom"],
      gap: 8,
      padding: 8,
      maxWidth: 360,
      maxHeight: 160,
      isVisible: () => isSelectionVisible(editor),
      onPosition: (placement: Placement) => {
        const next = placement.startsWith("bottom") ? "bottom" : "top";
        if (bubblePlacement() !== next) setBubblePlacement(next);
        linkFloating?.update();
      },
    });
    bubbleFloating?.destroy();
    bubbleFloating = attachment;
    onCleanup(() => {
      attachment.destroy();
      if (bubbleFloating === attachment) bubbleFloating = undefined;
    });
  });

  createEffect(() => {
    const isReady = ready();
    const open = linkOpen();
    const bubbleElement = bubbleEl();
    const floating = linkEl();
    const editor = instance;
    if (!isReady || !open || !bubbleElement || !floating || !editor) {
      linkFloating?.destroy();
      linkFloating = undefined;
      return;
    }

    const bubbleOnBottom = bubblePlacement() === "bottom";
    const placement: Placement = bubbleOnBottom ? "bottom" : "top";
    const fallbackPlacements: Placement[] = bubbleOnBottom ? ["top"] : ["bottom"];
    const reference = createVirtualReference(
      () => bubbleElement.getBoundingClientRect(),
      editor.view.dom,
    );
    const attachment = attachFloating({
      reference,
      floating,
      placement,
      fallbackPlacements,
      gap: 6,
      padding: 8,
      maxWidth: 340,
      maxHeight: 120,
      isVisible: () => isSelectionVisible(editor),
    });
    linkFloating?.destroy();
    linkFloating = attachment;
    onCleanup(() => {
      attachment.destroy();
      if (linkFloating === attachment) linkFloating = undefined;
    });
  });

  createEffect(() => {
    const isReady = ready();
    const open = slashOpen();
    const floating = slashEl();
    const editor = instance;
    if (!isReady || !open || !floating || !editor) {
      slashFloating?.destroy();
      slashFloating = undefined;
      return;
    }

    const reference = createVirtualReference(() => {
      const state = slash();
      if (!state) return zeroRect();
      try {
        const max = editor.state.doc.content.size;
        const pos = Math.max(0, Math.min(state.anchor, max));
        return caretRectFromCoords(editor.view.coordsAtPos(pos));
      } catch {
        return zeroRect();
      }
    }, editor.view.dom);
    const attachment = attachFloating({
      reference,
      floating,
      placement: "bottom-start",
      fallbackPlacements: ["top-start"],
      gap: 6,
      padding: 8,
      maxWidth: 260,
      maxHeight: 360,
      isVisible: () => {
        if (!slash()) return false;
        return isRectVisibleInContainer(
          reference.getBoundingClientRect(),
          mount.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight },
        );
      },
    });
    slashFloating?.destroy();
    slashFloating = attachment;
    onCleanup(() => {
      attachment.destroy();
      if (slashFloating === attachment) slashFloating = undefined;
    });
  });

  createEffect(() => {
    selectionTick();
    slash();
    bubbleFloating?.update();
    linkFloating?.update();
    slashFloating?.update();
  });

  createEffect(() => {
    if (!slash()) return;
    const index = slashIndex();
    const menu = slashMenuEl;
    if (!menu) return;
    const item = menu.querySelector<HTMLElement>(`[data-slash-index="${index}"]`);
    if (!item) return;
    const next = revealScrollTop(
      menu.scrollTop,
      menu.clientHeight,
      item.offsetTop,
      item.offsetTop + item.offsetHeight,
    );
    if (next !== menu.scrollTop) menu.scrollTop = next;
  });

  onCleanup(() => {
    clearScrollbarTimer();
    dragCleanup?.();
    bubbleFloating?.destroy();
    linkFloating?.destroy();
    slashFloating?.destroy();
    bubbleFloating = undefined;
    linkFloating = undefined;
    slashFloating = undefined;
    disposeDragHandle?.();
    disposeDragHandle = undefined;
    dragHandleEl = undefined;
    instance?.destroy();
    instance = undefined;
    setReady(false);
  });

  const markActive = (mark: string) => {
    // Read the tick so class lists update when the selection moves.
    selectionTick();
    return instance?.isActive(mark) ?? false;
  };

  return (
    <div
      ref={(element) => {
        root = element;
      }}
      class="relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div
        ref={(element) => {
          mount = element;
        }}
        class="editor-scroll min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-10 pb-24 pt-6"
        classList={{ "focus-mode": props.focusMode }}
      />

      <Show when={bubble()}>
        <div
          ref={(element) => setBubbleEl(element)}
          class="editor-floating format-bubble"
          role="toolbar"
          aria-label="Text formatting"
        >
          <MarkButton
            label="Bold"
            title="Bold (⌘B)"
            icon="bold"
            active={markActive("bold")}
            onClick={() => instance?.chain().focus().toggleBold().run()}
          />
          <MarkButton
            label="Italic"
            title="Italic (⌘I)"
            icon="italic"
            active={markActive("italic")}
            onClick={() => instance?.chain().focus().toggleItalic().run()}
          />
          <MarkButton
            label="Strikethrough"
            title="Strikethrough"
            icon="strikethrough"
            active={markActive("strike")}
            onClick={() => instance?.chain().focus().toggleStrike().run()}
          />
          <MarkButton
            label="Inline code"
            title="Inline code"
            icon="code"
            active={markActive("code")}
            onClick={() => instance?.chain().focus().toggleCode().run()}
          />
          <MarkButton
            label="Link"
            title="Link"
            icon="link"
            active={markActive("link")}
            pressed={false}
            expanded={linkOpen()}
            onClick={() => setLinkOpen((open) => !open)}
          />
        </div>
      </Show>

      <Show when={linkOpen() && bubble()}>
        <div
          ref={(element) => setLinkEl(element)}
          class="editor-floating link-popover"
          role="dialog"
          aria-label="Edit link"
        >
          <input
            class="link-input"
            placeholder="https://…"
            aria-label="Link URL"
            spellcheck={false}
            autocomplete="off"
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
          <Button variant="ghost" size="sm" onClick={() => setLinkOpen(false)}>
            Done
          </Button>
        </div>
      </Show>

      <Show when={slash()}>
        <div
          ref={(element) => {
            slashMenuEl = element;
            setSlashEl(element);
          }}
          class="editor-floating slash-menu"
          role="listbox"
          aria-label="Insert block"
          aria-activedescendant={
            commands().length > 0
              ? `slash-option-${commands()[slashIndex()]?.id ?? ""}`
              : undefined
          }
        >
          <Show
            when={commands().length > 0}
            fallback={<p class="slash-empty">No matching blocks</p>}
          >
            <For each={commands()}>
              {(command, index) => (
                <>
                  <Show
                    when={index() > 0 && commands()[index() - 1]?.group !== command.group}
                  >
                    <div class="slash-separator" role="separator" />
                  </Show>
                  <button
                    type="button"
                    id={`slash-option-${command.id}`}
                    class="slash-option"
                    data-slash-index={index()}
                    role="option"
                    aria-selected={index() === slashIndex()}
                    tabIndex={-1}
                    onMouseEnter={() => setSlashIndex(index())}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyCommand(command)}
                  >
                    <span class="slash-option-label">{command.label}</span>
                    <Show when={command.shortcut}>
                      <span class="slash-option-shortcut">{command.shortcut}</span>
                    </Show>
                  </button>
                </>
              )}
            </For>
          </Show>
        </div>
      </Show>
      <div
        ref={(element) => {
          scrollbarEl = element;
        }}
        class="editor-scrollbar"
        data-editor-scrollbar
        data-visible={scrollbarVisible() ? "true" : "false"}
        data-dragging={scrollbarDragging() ? "true" : "false"}
        aria-hidden="true"
        onPointerEnter={() => {
          scrollbarHovering = true;
          clearScrollbarTimer();
          if (syncScrollbar()) setScrollbarVisible(true);
        }}
        onPointerLeave={() => {
          scrollbarHovering = false;
          scheduleScrollbarHide();
        }}
        onPointerDown={onScrollbarPointerDown}
      >
        <Show when={thumbHeight() > 0}>
          <div
            ref={(element) => {
              thumbEl = element;
            }}
            class="editor-scrollbar-thumb"
            style={{
              top: `${thumbTop()}px`,
              height: `${thumbHeight()}px`,
            }}
          />
        </Show>
      </div>
    </div>
  );
}

function MarkButton(props: {
  label: string;
  title: string;
  icon: IconName;
  active: boolean;
  pressed?: boolean;
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      class="format-button"
      aria-label={props.label}
      aria-pressed={props.pressed === false ? undefined : props.active}
      aria-expanded={props.expanded}
      data-active={props.active ? "true" : undefined}
      data-open={props.expanded ? "true" : undefined}
      title={props.title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onClick}
    >
      <Icon name={props.icon} size={16} />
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
