import { Show, type JSX } from "solid-js";

export function Field(props: {
  label: string;
  hint?: string;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <label class={`block ${props.class ?? ""}`}>
      <span class="mb-1.5 block text-xs font-medium text-ink">{props.label}</span>
      {props.children}
      <Show when={props.hint}>
        <span class="mt-1.5 block text-xs leading-relaxed text-ink-muted">
          {props.hint}
        </span>
      </Show>
    </label>
  );
}
