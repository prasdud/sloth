import { createUniqueId, type JSX } from "solid-js";

import { Modal } from "./Modal";

export function Dialog(props: {
  title: string;
  description?: string;
  onClose: () => void;
  children: JSX.Element;
}) {
  const descriptionId = createUniqueId();

  return (
    <Modal
      label={props.title}
      describedBy={props.description ? descriptionId : undefined}
      class="max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-2xl sm:max-h-[calc(100vh-3rem)]"
      onClose={props.onClose}
    >
      <h2 class="text-base font-semibold tracking-tight">{props.title}</h2>
      {props.description ? (
        <p id={descriptionId} class="mt-1.5 text-[13px] leading-relaxed text-ink-muted">
          {props.description}
        </p>
      ) : null}
      <div class="mt-4">{props.children}</div>
    </Modal>
  );
}

export function DialogActions(props: { children: JSX.Element }) {
  return <div class="mt-5 flex flex-wrap justify-end gap-2">{props.children}</div>;
}
