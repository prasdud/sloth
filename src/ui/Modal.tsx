import { createSignal, onCleanup, onMount, type JSX } from "solid-js";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Shared modal behavior: focus containment, Escape, backdrop, and focus return. */
export function Modal(props: {
  label: string;
  describedBy?: string;
  class?: string;
  onClose: () => void;
  children: JSX.Element;
}) {
  const [dialogRef, setDialogRef] = createSignal<HTMLDivElement>();
  let previouslyFocused: HTMLElement | null = null;

  const focusable = () => {
    const dialog = dialogRef();
    return dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)) : [];
  };

  onMount(() => {
    previouslyFocused = document.activeElement as HTMLElement | null;
    const preferred = dialogRef()?.querySelector<HTMLElement>("[data-autofocus]");
    const first = preferred ?? focusable()[0];
    (first ?? dialogRef())?.focus();
  });

  onCleanup(() => {
    if (previouslyFocused?.isConnected) previouslyFocused.focus();
  });

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      props.onClose();
      return;
    }

    if (event.key !== "Tab") return;
    const items = focusable();
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      event.preventDefault();
      dialogRef()?.focus();
      return;
    }

    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === dialogRef()) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      class="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px] sm:p-6"
      onClick={props.onClose}
      role="presentation"
    >
      <div
        ref={setDialogRef}
        tabIndex={-1}
        class={`modal-panel ${props.class ?? ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        aria-describedby={props.describedBy}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {props.children}
      </div>
    </div>
  );
}
