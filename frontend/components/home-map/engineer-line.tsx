import { Radio } from "lucide-react";

/**
 * The radio chip before the engineer's line: the ask box's, a size down, without its key-up. The typed copy's `waits`
 * for the first word, so the chip keys up with the line instead of standing alone under the headline as the map draws.
 */
function Chip({ waits = false }: { waits?: boolean }) {
  return (
    <span
      data-line-chip={waits ? "" : undefined}
      className={`slant relative mr-2 inline-flex h-[18px] w-6 -translate-y-px items-center justify-center bg-pw-red align-middle [--slant:4px]${
        waits ? " opacity-0 transition-opacity duration-150 ease-out group-data-typing/line:opacity-100" : ""
      }`}
    >
      <Radio className="h-[11px] w-[11px] text-pw-on-red" strokeWidth={2.6} />
    </span>
  );
}

/**
 * One copy of the line: screen readers get it whole, named as the engineer's (the chip says so to the eye); an unseen
 * copy holds its room from the first frame, so nothing moves as it types; the map's clock (season-map.tsx) types into
 * `[data-line-typed]` over it, the rest of the text still there unseen so it wraps as the whole line does, and marks
 * the copy `data-typing` from its first character. Under reduced motion the room's copy shows, whole.
 */
function Copy({ text, className }: { text: string; className: string }) {
  return (
    <span className={`relative ${className}`}>
      {/* Not selectable: copying the line takes the words shown once */}
      <span className="sr-only select-none">Your AI race engineer: </span>
      <span data-line="" className="sr-only select-none">
        {text}
      </span>
      {/* Under reduced motion it takes its wrapper's visibility, so an open answer's unseen room hides it too */}
      <span aria-hidden="true" data-line-sizer="" className="invisible motion-reduce:[visibility:inherit]">
        <Chip />
        {text}
      </span>
      <span aria-hidden="true" data-line-over="" className="group/line absolute inset-0 motion-reduce:hidden">
        <Chip waits />
        <span data-line-typed="" data-text={text}>
          <span />
          <span className="invisible" />
        </span>
      </span>
    </span>
  );
}

/**
 * The engineer's line under the homepage's headline (DESIGN.md, The homepage): its radio chip, the briefing's opening
 * line and an invitation in its voice, typed in as the map's drawing ends. "Tap" where the reader touches (a phone, or
 * a tablet without a fine pointer), "Click" where they point.
 */
export function EngineerLine({ text, phoneText, className }: { text: string; phoneText: string; className: string }) {
  return (
    <p className={className}>
      <Copy text={phoneText} className="block min-[760px]:pointer-fine:hidden" />
      <Copy text={text} className="hidden min-[760px]:pointer-fine:block" />
    </p>
  );
}
