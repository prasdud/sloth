import { createSignal, onCleanup, onMount, type JSX } from "solid-js";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog(props: {
  title: string;
  description?: string;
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
    const first = focusable()[0];
    (first ?? dialogRef())?.focus();
  });

  onCleanup(() => {
    previouslyFocused?.focus?.();
  });

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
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
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-6"
      onClick={props.onClose}
      role="presentation"
    >
      <div
        ref={setDialogRef}
        tabIndex={-1}
        class="w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <h2 class="text-sm font-semibold">{props.title}</h2>
        {props.description ? (
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">{props.description}</p>
        ) : null}
        <div class="mt-4">{props.children}</div>
      </div>
    </div>
  );
}

export function DialogActions(props: { children: JSX.Element }) {
  return <div class="mt-5 flex justify-end gap-2">{props.children}</div>;
}
