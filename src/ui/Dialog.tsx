import type { JSX } from "solid-js";

export function Dialog(props: {
  title: string;
  description?: string;
  onClose: () => void;
  children: JSX.Element;
}) {
  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-6"
      onClick={props.onClose}
      role="presentation"
    >
      <div
        class="w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        onClick={(event) => event.stopPropagation()}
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
