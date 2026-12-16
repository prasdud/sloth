import { Show } from "solid-js";

import type { DeleteStrategy } from "../lib/ipc";
import { Icon } from "../ui/Icon";

export function DeleteStrategyOptions(props: {
  strategy: DeleteStrategy;
  onChange: (strategy: DeleteStrategy) => void;
}) {
  return (
    <div class="space-y-2" role="radiogroup" aria-label="What happens to child pages?">
      <StrategyOption
        label="Move child pages up"
        description="Children stay in the tree, one level higher."
        selected={props.strategy === "move_children_up"}
        onSelect={() => props.onChange("move_children_up")}
      />
      <StrategyOption
        label="Delete the page and its children"
        description="The whole subtree moves to the trash together."
        selected={props.strategy === "delete_subtree"}
        onSelect={() => props.onChange("delete_subtree")}
      />
    </div>
  );
}

function StrategyOption(props: {
  label: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      class="flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors"
      classList={{
        "border-accent bg-accent/8": props.selected,
        "border-line hover:border-ink-muted/35 hover:bg-line/35": !props.selected,
      }}
      onClick={props.onSelect}
      role="radio"
      aria-checked={props.selected}
    >
      <span
        class="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border"
        classList={{
          "border-accent bg-accent text-accent-contrast": props.selected,
          "border-line bg-surface": !props.selected,
        }}
        aria-hidden="true"
      >
        <Show when={props.selected}>
          <Icon name="check" size={11} />
        </Show>
      </span>
      <span class="min-w-0 flex-1">
        <span class="block text-xs font-medium text-ink">{props.label}</span>
        <span class="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">
          {props.description}
        </span>
      </span>
    </button>
  );
}
