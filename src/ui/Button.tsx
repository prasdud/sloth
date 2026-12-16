import { splitProps, type JSX } from "solid-js";

export type ButtonVariant = "solid" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BASE =
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium transition-[background-color,border-color,color,opacity] duration-150 disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 min-w-7 text-xs",
  md: "h-8 min-w-8 text-[13px]",
};

const VARIANTS: Record<ButtonVariant, string> = {
  solid:
    "bg-accent px-3 text-accent-contrast shadow-sm hover:bg-accent/90 active:bg-accent/80",
  secondary:
    "border border-line bg-surface px-3 text-ink shadow-sm hover:border-ink-muted/40 hover:bg-line/35",
  ghost: "px-2 text-ink-muted hover:bg-line/45 hover:text-ink active:bg-line/60",
  danger:
    "bg-danger px-3 text-danger-contrast shadow-sm hover:bg-danger/90 active:bg-danger/80",
};

export function Button(
  props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
  },
) {
  const [local, rest] = splitProps(props, ["variant", "size", "class", "type"]);
  const variant = () => local.variant ?? "ghost";
  const size = () => local.size ?? "sm";

  return (
    <button
      {...rest}
      class={`${BASE} ${SIZES[size()]} ${VARIANTS[variant()]} ${local.class ?? ""}`}
      type={local.type ?? "button"}
    />
  );
}
