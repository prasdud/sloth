/** Small indeterminate spinner used while an AI run or resource is loading. */
export function Spinner(props: { class?: string }) {
  return (
    <span
      class={`inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent opacity-70 ${props.class ?? ""}`}
      aria-hidden="true"
    />
  );
}

/** Quiet inline loading row shared by AI panels. */
export function LoadingLine(props: { label?: string; class?: string }) {
  return (
    <div
      class={`flex items-center justify-center gap-2 px-4 py-6 text-xs leading-relaxed text-ink-muted ${props.class ?? ""}`}
      role="status"
      aria-live="polite"
    >
      <Spinner />
      <span>{props.label ?? "Loading…"}</span>
    </div>
  );
}

/** Renders a count with a singular/plural noun. */
export function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}
