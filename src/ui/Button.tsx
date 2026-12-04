import type { JSX } from "solid-js";

type Variant = "solid" | "ghost" | "danger";

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent";

const VARIANTS: Record<Variant, string> = {
  solid: "bg-accent px-3 py-1.5 text-white hover:opacity-90",
  ghost: "px-2 py-1 text-ink-muted hover:bg-line/60 hover:text-ink",
  danger: "bg-danger px-3 py-1.5 text-white hover:opacity-90",
};

export function Button(
  props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant },
) {
  const variant = () => props.variant ?? "ghost";
  return (
    <button
      {...props}
      class={`${BASE} ${VARIANTS[variant()]} ${props.class ?? ""}`}
      type={props.type ?? "button"}
    />
  );
}
