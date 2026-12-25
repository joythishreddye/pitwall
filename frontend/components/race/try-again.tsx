import { RefreshCw } from "lucide-react";

/** The light pages' way to load again what didn't come. */
export function TryAgain({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-disabled={busy}
      className="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-[16px] font-semibold underline decoration-map-line underline-offset-4 hover:decoration-map-ink"
    >
      <RefreshCw className={busy ? "size-[18px] animate-spin" : "size-[18px]"} strokeWidth={2} aria-hidden="true" />
      {busy ? "Trying again…" : "Try again"}
    </button>
  );
}
