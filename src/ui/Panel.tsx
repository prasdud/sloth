import type { JSX } from "solid-js";

import { Button } from "./Button";
import { Icon } from "./Icon";

export function PanelHeader(props: {
  title: string;
  actions?: JSX.Element;
  onClose?: () => void;
  closeLabel?: string;
}) {
  return (
    <header class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
      <h2 class="min-w-0 truncate text-xs font-semibold tracking-normal text-ink">
        {props.title}
      </h2>
      <div class="flex shrink-0 items-center gap-1">
        {props.actions}
        {props.onClose ? (
          <Button
            variant="ghost"
            class="!size-7 !p-0"
            aria-label={props.closeLabel ?? `Close ${props.title}`}
            title={props.closeLabel ?? "Close"}
            onClick={props.onClose}
          >
            <Icon name="close" size={15} />
          </Button>
        ) : null}
      </div>
    </header>
  );
}

export function PanelSection(props: {
  title?: string;
  actions?: JSX.Element;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <section class={`border-b border-line/70 px-4 py-3 ${props.class ?? ""}`}>
      {props.title || props.actions ? (
        <div class="mb-2 flex min-h-5 items-center justify-between gap-2">
          {props.title ? (
            <h3 class="text-[11px] font-semibold tracking-wide text-ink-muted">
              {props.title}
            </h3>
          ) : (
            <span />
          )}
          {props.actions}
        </div>
      ) : null}
      {props.children}
    </section>
  );
}

export function EmptyState(props: {
  title: string;
  description?: string;
  actions?: JSX.Element;
  class?: string;
}) {
  return (
    <div class={`flex flex-col items-center px-6 py-8 text-center ${props.class ?? ""}`}>
      <p class="text-[13px] font-medium text-ink">{props.title}</p>
      {props.description ? (
        <p class="mt-1 max-w-xs text-xs leading-relaxed text-ink-muted">
          {props.description}
        </p>
      ) : null}
      {props.actions ? (
        <div class="mt-4 flex flex-wrap justify-center gap-2">{props.actions}</div>
      ) : null}
    </div>
  );
}
