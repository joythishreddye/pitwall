"use client";

import { memo, useEffect, useRef, type RefObject } from "react";
import Link from "next/link";
import { getTeamHexColor } from "@/lib/constants/teams";
import { takeOff } from "@/lib/race/glide";
import { SeasonLine, type DrawnRace, type Hand } from "@/lib/races/drawing";
import type { SeasonRace } from "@/lib/races/season";
import { Car } from "./car";

/** How the line draws a race: its laps' leaders once it has run, its place in pencil before. */
function drawn({ race, state, line, label }: SeasonRace): DrawnRace {
  const names = [label, race.circuit.location, race.circuit.country].filter((name) => name !== null);
  return { round: race.round, laps: line?.laps ?? 1, led: line?.led ?? null, pencil: state !== "run", names };
}

/** What a screen reader hears of a race on the line: how it was won, and who was in front, lap by lap. */
function spoken({ race, line, headline, fact, place, day }: SeasonRace): string {
  const led = line?.led.map(({ last, from, to }) => `${last} led ${from === to ? `lap ${from}` : `laps ${from} to ${to}`}.`) ?? [];
  return [`Round ${race.round}. ${race.name}, ${place}, ${day}.`, headline, fact, ...led].join(" ");
}

/**
 * The page's star: the season as one line that loops each time somebody else goes in front (lib/races/drawing.ts paints
 * it and follows the hand). Each race is a link to its page, laid over its part of the line; the drawing alone writes
 * their names and places. Bare, with its room kept, until there are races.
 */
export const Line = memo(function Line({
  label,
  races,
  words,
  onHand,
}: {
  label: string;
  races: SeasonRace[] | null;
  words: RefObject<HTMLElement | null>;
  onHand: (hand: Hand | null, spoken: boolean) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const line = useRef<SeasonLine | null>(null);
  useEffect(() => {
    if (!stage.current || !words.current) return;
    const it = new SeasonLine(stage.current, { colour: getTeamHexColor, onHand, words: words.current });
    line.current = it;
    return () => {
      line.current = null;
      it.destroy();
    };
  }, [words, onHand]);
  useEffect(() => {
    if (races) line.current?.show(races.map(drawn));
  }, [races]);

  return (
    <div
      ref={stage}
      role={races ? "group" : undefined}
      aria-label={races ? label : undefined}
      aria-describedby={races ? "line-keys" : undefined}
      className="relative isolate mt-[5px] min-h-0 min-w-0 touch-pan-y touch-pinch-zoom overflow-clip select-none [-webkit-tap-highlight-color:transparent]"
    >
      <canvas data-s="paper" aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 block size-full" />
      <canvas data-s="ink" aria-hidden="true" className="pointer-events-none absolute inset-0 z-1 block size-full" />
      <canvas data-s="nib" aria-hidden="true" className="pointer-events-none absolute inset-0 z-2 block size-full" />
      <Car
        data-s="car"
        data-out=""
        className="pointer-events-none absolute top-0 left-0 z-3 origin-center overflow-visible will-change-transform data-out:hidden"
      />
      {races?.map((it, i) => (
        <Link
          key={it.race.id}
          data-race={i}
          href={`/races/${it.race.id}`}
          prefetch={false}
          draggable={false}
          tabIndex={i ? -1 : 0}
          // The race under the hand is the one in the words, with its track
          onClick={(e) => takeOff(it.race.id, document.querySelector<SVGSVGElement>(`[data-opens="${it.race.id}"] [data-track]`), e)}
          aria-label={spoken(it)}
          data-ring-inside=""
          className="group absolute z-4 block min-w-0"
        >
          <span
            aria-hidden="true"
            className="absolute flex -translate-1/2 items-baseline justify-center gap-[7px] leading-[1.1] whitespace-nowrap max-[760px]:gap-1 max-[560px]:gap-[3px]"
          >
            <span className="text-[13px] leading-none font-medium text-map-soft tabular-nums min-[1600px]:text-[14px] max-[760px]:text-[12px] [&[hidden]]:hidden">
              {String(it.race.round).padStart(2, "0")}
            </span>
            <span className="font-display leading-[1.1] font-semibold group-data-hot:font-extrabold" />
            <i className="absolute -bottom-1.5 left-0 hidden h-0.5 w-full origin-left bg-map-ink group-data-back:origin-right group-data-hot:block max-[760px]:-bottom-1 max-[760px]:h-[1.5px]" />
          </span>
        </Link>
      ))}
      <p id="line-keys" className="sr-only">
        The line follows the races in order. Each loop is one change of leader. Use the left and right arrow keys to move between races, up
        and down to move between rows, and Shift with left or right to move a lap. Enter opens the race. Escape goes back to the season.
      </p>
    </div>
  );
});
