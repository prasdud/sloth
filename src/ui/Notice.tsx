import { Show, type JSX } from "solid-js";

import { Icon } from "./Icon";

export type NoticeVariant = "neutral" | "success" | "warning" | "danger";

const STYLES: Record<NoticeVariant, string> = {
  neutral: "border-line bg-canvas/70 text-ink-muted",
  success: "border-positive/30 bg-positive/8 text-positive",
  warning: "border-warning/35 bg-warning/10 text-warning",
  danger: "border-danger/35 bg-danger/8 text-danger",
};

export function Notice(props: {
  variant?: NoticeVariant;
  children: JSX.Element;
  class?: string;
  action?: JSX.Element;
}) {
  const variant = () => props.variant ?? "neutral";
  return (
    <div
      class={`flex items-start gap-2 px-3 py-2 text-xs leading-relaxed ${STYLES[variant()]} ${props.class ?? ""}`}
      role={variant() === "danger" ? "alert" : "status"}
      aria-live={variant() === "danger" ? "assertive" : "polite"}
    >
      <Icon
        name={
          variant() === "success" ? "check" : variant() === "neutral" ? "info" : "alert"
        }
        size={14}
        class="mt-0.5"
      />
      <div class="min-w-0 flex-1 break-words">{props.children}</div>
      <Show when={props.action}>
        {(action) => <div class="shrink-0">{action()}</div>}
      </Show>
    </div>
  );
}
