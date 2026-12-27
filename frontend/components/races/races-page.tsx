"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TryAgain } from "@/components/race/try-again";
import { ApiError } from "@/lib/api-client";
import { CURRENT_SEASON } from "@/lib/constants/season";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { useRaceCalendar, useSeasons } from "@/lib/hooks/use-races";
import { useRoom, type Room } from "@/lib/hooks/use-room";
import { useSeasonLines } from "@/lib/hooks/use-season-lines";
import { SEASONS_WITH_LAPS } from "@/lib/race/files";
import { clock, told } from "@/lib/race/day";
import type { Hand } from "@/lib/races/drawing";
import { atRest, seasonOf } from "@/lib/races/season";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import { cn } from "@/lib/utils";
import { Down } from "./arrows";
import { JUMP, JUMP_ICON } from "./jump";
import { Line } from "./season-line";
import { SeasonList } from "./season-list";
import { RaceWords, RestWords } from "./season-words";
import { SeasonYears } from "./season-years";

/** The Races page: a season as the line of its leaders, then its races in a list. */
export function RacesPage() {
  const asked = useSearchParams().get("season");
  return <Season season={asked && /^\d{4}$/.test(asked) ? Number(asked) : CURRENT_SEASON} />;
}

/** The page before the address is read: everything in its place, and no season in it yet. */
export function RacesWaiting() {
  const words = useRef<HTMLDivElement>(null);
  return (
    <Fold season={null}>
      <Line label="" races={null} words={words} onHand={nothing} />
      <div ref={words} />
    </Fold>
  );
}

const nothing = () => {};

/** One season, then the next in the same place: the links stay, so a keyboard keeps its focus on the one it pressed. */
function Season({ season }: { season: number }) {
  const calendar = useRaceCalendar(season);
  const laps = useSeasonLines(season);
  const { data, dataUpdatedAt, error } = calendar;
  const { lines } = laps;
  // Which races are over is read on the reader's clock, as it was when they came
  const races = useMemo(() => (data?.length ? seasonOf(data, lines, dataUpdatedAt) : null), [data, lines, dataUpdatedAt]);
  const shown = lines === "loading" ? null : races;
  const rest = useMemo(() => (shown ? atRest(shown, lines) : null), [shown, lines]);

  const words = useRef<HTMLDivElement>(null);
  const room = useRoom(words);
  const [held, setHeld] = useState<{ season: number; hand: Hand | null; aloud: boolean } | null>(null);
  const onHand = useCallback((hand: Hand | null, aloud: boolean) => setHeld({ season, hand, aloud }), [season]);
  // A hand on another season's line isn't on this one's
  const hand = held?.season === season ? held.hand : null;
  const at = hand && shown?.[hand.race];
  const next = races?.find((r) => r.state === "ahead");

  return (
    <>
      <Fold season={season} count={races?.length}>
        <Line key={season} label={`${season}: ${rest?.title.join(" ").trim()}`} races={shown} words={words} onHand={onHand} />
        <div ref={words} className="relative mx-[clamp(16px,3vw,44px)] min-w-0">
          {rest ? (
            <RestWords title={rest.title} under={`${rest.under.join(" ")}${rest.loops ? " Slide along the line to explore every lap." : ""}`} room={room} hidden={Boolean(at)} cars>
              <p>
                {rest.under.join(" ")}{" "}
                {rest.loops ? (
                  <>
                    <span className="pointer-coarse:hidden">Move</span>
                    <span className="hidden pointer-coarse:inline">Slide</span> along the line to explore every lap.
                  </>
                ) : null}
              </p>
              {lines === "failed" ? <TryAgain busy={laps.isFetching} onClick={() => void laps.refetch()} /> : null}
            </RestWords>
          ) : data ? (
            races ? <Loading /> : <NoRaces season={season} room={room} />
          ) : error instanceof ApiError && error.status === 404 ? (
            <NoRaces season={season} room={room} />
          ) : error ? (
            <RestWords title={["Couldn't load the races.", ""]} room={room}>
              <p>The race data isn&apos;t answering right now.</p>
              <TryAgain busy={calendar.isFetching} onClick={() => void calendar.refetch()} />
            </RestWords>
          ) : (
            <Loading />
          )}
          {hand && at ? (
            <RaceWords of={at} hand={hand} room={room} note={at === next && at.race.date && at.race.time ? <Left race={at.race} /> : undefined} />
          ) : null}
        </div>
      </Fold>
      {races ? <SeasonList season={season} races={races} lines={lines} /> : null}
      <p role="status" className="sr-only">
        {held?.aloud && hand?.spell ? `Lap ${hand.lap}. ${hand.spell.last} was in front.` : ""}
      </p>
    </>
  );
}

/** Waits a moment before it says so, so a quick load never flashes it. */
function Loading() {
  return (
    <p role="status" className="flex h-full animate-map-wait items-center text-[clamp(16px,1.03vw,20px)] font-medium text-map-soft">
      Loading the season…
    </p>
  );
}

function NoRaces({ season, room }: { season: number; room: Room | null }) {
  return (
    <RestWords title={[`No races for ${season}.`, ""]} room={room}>
      <Link
        href="/races"
        className="inline-flex min-h-11 items-center font-semibold text-map-ink underline decoration-map-line underline-offset-4 hover:decoration-map-ink"
      >
        See the {CURRENT_SEASON} season
      </Link>
    </RestWords>
  );
}

/** How long is left to the next race, and when it starts on the reader's own clock. */
function Left({ race }: { race: RaceCalendarItem }) {
  const left = useCountdown(race.date ?? undefined, race.time);
  if (!left || !race.date || !race.time) return null;
  if (!(left.days + left.hours + left.minutes + left.seconds)) return "It's under way.";
  return `Lights out in ${told(left)}, on ${clock(race.date, race.time)} your time.`;
}

/** The first window: the seasons, then the line and the words under it. It fills the screen under the top bar. */
function Fold({ season, count, children }: { season: number | null; count?: number; children: React.ReactNode }) {
  const { data } = useSeasons();
  const years = useMemo(() => [...new Set([...SEASONS_WITH_LAPS, ...(data ?? []).map((s) => s.year)])].sort((a, b) => a - b), [data]);
  return (
    <section
      aria-label={season ? `The ${season} season` : "The season"}
      className="relative grid h-[calc(max(710px,100svh)-70px)] grid-cols-1 grid-rows-[55px_minmax(0,1fr)_clamp(157px,20.5vh,212px)] max-[1080px]:grid-rows-[52px_minmax(0,1fr)_clamp(149px,20.5vh,185px)] max-[760px]:h-[calc(max(700px,100svh)-58px)] max-[760px]:grid-rows-[auto_minmax(0,1fr)_165px] max-[560px]:grid-rows-[auto_minmax(0,1fr)_169px] max-[450px]:h-[calc(max(749px,100svh)-58px)]"
    >
      <div className="flex min-w-0 items-center justify-between gap-5 px-[clamp(16px,3vw,44px)] max-[760px]:block max-[760px]:px-2.5 max-[450px]:px-3">
        <SeasonYears years={years} season={season} />
        {count ? (
          // A phone has it in the top bar, beside the menu
          <a href="#list" className={cn(JUMP, "max-[760px]:absolute max-[760px]:-top-[51px] max-[760px]:right-[62px] max-[760px]:z-6")}>
            All {count} races
            <Down className={cn(JUMP_ICON, "group-hover:translate-y-[3px]")} />
          </a>
        ) : null}
      </div>
      {children}
    </section>
  );
}
