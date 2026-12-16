import { Fragment } from "react";
import { Radio } from "lucide-react";
import { lineParts } from "@/lib/season-map";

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

/** The line's key: the name of the driver whose wins the map lights, and the colour it's set in. */
export interface LineKey {
  name: string;
  color: string;
}

/**
 * One copy of the line: screen readers get it whole, named as the engineer's (the chip says so to the eye); an unseen
 * copy holds its room from the first frame, so nothing moves as it types; the map's clock (season-map.tsx) types into
 * `[data-line-typed]` over it, the rest of the text still there unseen so it wraps as the whole line does, and marks
 * the copy `data-typing` from its first character. The key's name is set in its colour: the line types in parts, each
 * from where it starts (`data-from`). Under reduced motion the room's copy shows, whole.
 */
function Copy({ text, className, lineKey, chip }: { text: string; className: string; lineKey: LineKey | null; chip: boolean }) {
  const parts = lineParts(text, lineKey?.name ?? null);
  const paint = (key: boolean) => (key && lineKey ? { color: lineKey.color } : undefined);
  return (
    <span className={`relative ${className}`}>
      {/* Not selectable: copying the line takes the words shown once */}
      <span className="sr-only select-none">Your AI race engineer: </span>
      <span data-line="" className="sr-only select-none">
        {text}
      </span>
      {/* Under reduced motion it takes its wrapper's visibility, so an open answer's unseen room hides it too */}
      <span aria-hidden="true" data-line-sizer="" className="invisible motion-reduce:[visibility:inherit]">
        {chip && <Chip />}
        {parts.map((p) =>
          p.key ? (
            <span key={p.from} data-line-key="" style={paint(true)}>
              {p.text}
            </span>
          ) : (
            <Fragment key={p.from}>{p.text}</Fragment>
          ),
        )}
      </span>
      <span aria-hidden="true" data-line-over="" className="group/line absolute inset-0 motion-reduce:hidden">
        {chip && <Chip waits />}
        {parts.map((p) => (
          <span key={p.from} data-line-typed="" data-text={p.text} data-from={p.from || undefined} style={paint(p.key)}>
            <span />
            <span className="invisible" />
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * The engineer's line (DESIGN.md, The homepage): the briefing's opening line and an invitation in its voice, typed in
 * as the map's drawing ends. Under the headline with its radio chip on a phone and a tablet; from 1100px inside the
 * ask box at speech size, under the box's own chip (`chip` off). "Tap" where the reader touches (a phone, or a tablet
 * without a fine pointer), "Click" where they point. `lineKey` sets the name of the driver whose wins light in their
 * colour, the map's key.
 */
export function EngineerLine({
  text,
  phoneText,
  className,
  lineKey = null,
  chip = true,
}: {
  text: string;
  phoneText: string;
  className: string;
  lineKey?: LineKey | null;
  chip?: boolean;
}) {
  return (
    <p className={className}>
      <Copy text={phoneText} lineKey={lineKey} chip={chip} className="block min-[760px]:pointer-fine:hidden" />
      <Copy text={text} lineKey={lineKey} chip={chip} className="hidden min-[760px]:pointer-fine:block" />
    </p>
  );
}
