import { createSignal, Show } from "solid-js";

import { Button } from "./Button";
import { Icon } from "./Icon";

/** Compact path display that preserves the identifiable tail and offers a copy action. */
export function PathText(props: { value: string; class?: string; copy?: boolean }) {
  const [copied, setCopied] = createSignal(false);

  const copy = async () => {
    await navigator.clipboard.writeText(props.value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <span class={`flex min-w-0 items-center gap-1 ${props.class ?? ""}`}>
      <span
        class="min-w-0 flex-1 truncate text-left font-mono text-xs"
        dir="rtl"
        title={props.value}
        aria-label={props.value}
      >
        <bdi dir="ltr">{props.value}</bdi>
      </span>
      <Show when={props.copy ?? true}>
        <Button
          variant="ghost"
          class="!size-7 !p-0"
          title={copied() ? "Copied" : "Copy path"}
          aria-label={copied() ? "Path copied" : "Copy path"}
          onClick={() => void copy()}
        >
          <Icon name={copied() ? "check" : "copy"} size={14} />
        </Button>
      </Show>
    </span>
  );
}
