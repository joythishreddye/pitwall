import { circuitPaths, getCircuitMeta } from "@/lib/constants/circuits";
import type { RaceInBrief } from "@/lib/schemas/races";
import { RaceBar } from "./race-bar";

/** The page's first window: which race, the flag, then the words and the ask box. It fills the screen under the top bar. */
export function Fold({
  race,
  label = "The race",
  result = false,
  children,
}: {
  race: RaceInBrief | null;
  /** What a screen reader calls this part, on a page with no race */
  label?: string;
  /** There's a full result under it to go to */
  result?: boolean;
  children: React.ReactNode;
}) {
  const meta = race ? getCircuitMeta(race.circuit.name) : undefined;
  return (
    <section
      aria-label={label}
      className="grid h-[calc(max(760px,100svh)-70px)] grid-rows-[76px_minmax(0,1fr)_clamp(188px,22svh,236px)] px-[clamp(16px,3vw,44px)] max-[760px]:h-[calc(max(794px,100svh)-58px)] max-[760px]:grid-rows-[58px_minmax(0,1fr)_282px] max-[760px]:px-4"
    >
      {race ? <RaceBar race={race} circuit={meta ? circuitPaths[meta.key] : null} result={result} /> : <div />}
      {children}
    </section>
  );
}

/** The words and the ask box under the flag. */
export const LOWER =
  "grid min-w-0 grid-cols-[minmax(0,1fr)_min(32vw,440px)] items-center gap-[clamp(32px,4.5vw,94px)] pb-[clamp(10px,1.6vh,22px)] max-[1120px]:grid-cols-[minmax(0,1fr)_min(36vw,380px)] max-[1120px]:gap-7 max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,1fr)_133px] max-[760px]:gap-x-0 max-[760px]:gap-y-1 max-[760px]:pb-2.5";
