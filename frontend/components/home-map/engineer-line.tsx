import { Radio } from "lucide-react";

/** The radio chip before the engineer's line: the ask box's, a size down, without its key-up. */
function Chip() {
  return (
    <span className="slant relative mr-2 inline-flex h-[18px] w-6 -translate-y-px items-center justify-center bg-pw-red align-middle [--slant:4px]">
      <Radio className="h-[11px] w-[11px] text-pw-on-red" strokeWidth={2.6} />
    </span>
  );
}

/**
 * One breakpoint's copy of the line: screen readers get it whole; an unseen copy holds its room from the first frame,
 * so nothing moves as it types; the map's clock (season-map.tsx) types into `[data-line-typed]` over it, the rest of
 * the text still there unseen so it wraps as the whole line does. Under reduced motion the room's copy shows, whole.
 */
function Copy({ text, className }: { text: string; className: string }) {
  return (
    <span className={`relative ${className}`}>
      <span data-line="" className="sr-only">
        {text}
      </span>
      {/* Under reduced motion it takes its wrapper's visibility, so an open answer's unseen room hides it too */}
      <span aria-hidden="true" data-line-sizer="" className="invisible motion-reduce:[visibility:inherit]">
        <Chip />
        {text}
      </span>
      <span aria-hidden="true" data-line-over="" className="absolute inset-0 motion-reduce:hidden">
        <Chip />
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
 * line and an invitation in its voice, typed in as the map's drawing ends ("Tap" on a phone).
 */
export function EngineerLine({ text, phoneText, className }: { text: string; phoneText: string; className: string }) {
  return (
    <p className={className}>
      <Copy text={phoneText} className="block min-[760px]:hidden" />
      <Copy text={text} className="hidden min-[760px]:block" />
    </p>
  );
}
