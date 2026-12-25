"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { ApiError } from "@/lib/api-client";
import { raceDay } from "@/lib/format";
import { useCountdown, raceStart, type Countdown } from "@/lib/hooks/use-countdown";
import { useRaceDetail } from "@/lib/hooks/use-races";
import { useReplay } from "@/lib/hooks/use-replay";
import { isRaceId } from "@/lib/race-id";
import { formatDay } from "@/lib/race/day";
import { resultOf } from "@/lib/race/result";
import type { RaceDetail } from "@/lib/schemas/races";
import { CarSymbols } from "./cars";
import { Fold, LOWER } from "./fold";
import { RaceAsk } from "./race-ask";
import { RaceView } from "./race-view";
import { Star } from "./star";
import { useEngineer } from "./use-engineer";
import { Words } from "./words";

/** A race's page: the race on a chequered flag. Light top to bottom, the top bar and the credit included (data-light). */
export function RacePage({ raceId }: { raceId: number }) {
  // A race opens on its flag. Until its result is in, the page is hardly taller than the window, so a reader who clicked
  // from far down a list lands a little way down it: Next leaves that, since the page's top is in view, and as the result
  // arrives the browser holds on to the credit line and ends at the foot. At the very top it holds on to nothing.
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (window.scrollY > 0 && page.current && page.current.getBoundingClientRect().top >= 0) window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  return (
    <div ref={page} data-light="" id="top" className="font-body text-map-ink">
      <CarSymbols />
      <Body raceId={raceId} />
    </div>
  );
}

function Body({ raceId }: { raceId: number }) {
  const { data: race, error, refetch, isFetching } = useRaceDetail(raceId);
  const run = race && race.results.length > 0 ? race : undefined;
  const laps = useReplay(run);
  const result = useMemo(
    () => (run && (laps.data || laps.path === null || laps.isError) ? resultOf(run.results, laps.data ?? null) : null),
    [run, laps.data, laps.path, laps.isError],
  );

  // No race to show. An id that can't name a race (no request is made) or a 404 means the race doesn't exist; anything
  // else is a failed load the reader can try again. A background refetch that fails keeps the race already on screen
  if (!race) {
    if (!isRaceId(raceId) || (error instanceof ApiError && error.status === 404)) return <NoSuchRace />;
    if (error) {
      return (
        <Waiting headline="Couldn't load this race." line="The race data isn't answering right now.">
          <TryAgain busy={isFetching} onClick={() => void refetch()} />
        </Waiting>
      );
    }
    return <Loading race={null} />;
  }
  if (!run) return <NotRun race={race} />;
  if (!result) return <Loading race={race} />;
  const failed = laps.isError && !laps.data;
  return (
    // A race whose laps came after all, or whose result has changed since, starts again from its opening
    <RaceView key={`${failed} ${result.rows.map((r) => [r.code, r.place, r.time].join()).join(" ")}`} race={race} result={result} noLaps={failed ? "failed" : "none"}>
      {failed ? <TryAgain busy={laps.isFetching} onClick={() => void laps.refetch()} /> : null}
    </RaceView>
  );
}

const nothing = () => {};

/** The page with no race to show: bare cloth, and the words that say why. */
function Waiting({ headline, line, children }: {
  headline: string;
  line: string;
  children?: React.ReactNode;
}) {
  return (
    <Fold race={null}>
      <Star drawing={null} onLap={nothing} />
      <div className={LOWER}>
        <Words name={null} headline={headline} line={line} said={null} onHide={nothing}>
          {children}
        </Words>
        <div />
      </div>
    </Fold>
  );
}

/** Waits a moment before it says so, so a quick load never flashes it. */
function Loading({ race }: { race: RaceDetail | null }) {
  return (
    <Fold race={race}>
      <Star drawing={null} onLap={nothing} />
      <div className={LOWER}>
        <p role="status" className="animate-map-wait text-[clamp(16px,1.03vw,20px)] font-medium text-map-soft">
          Loading the race…
        </p>
      </div>
    </Fold>
  );
}

/** A race with no result yet: before it, when it starts; after it, that the result is still to come. The engineer answers. */
function NotRun({ race }: { race: RaceDetail }) {
  const left = useCountdown(race.date ?? undefined, race.time);
  const offers = useMemo(
    () => [{ question: `Who won the ${race.name} last year?` }, { question: `What makes the ${race.name} track hard to drive?` }],
    [race.name],
  );
  const { said, hide, box } = useEngineer({ race, offers, onView: nothing });
  // Null until the page is up in the browser, whose clock says how long is left
  if (race.date && !left) return <Loading race={race} />;
  const day = formatDay(raceDay(race));
  const place = race.circuit.location ?? race.circuit.name;
  const ahead = left ? left.days + left.hours + left.minutes + left.seconds > 0 : true;
  const starts = left && race.date && race.time ? `Lights out in ${told(left)}, on ${clock(race.date, race.time)} your time. ` : "";
  return (
    <Fold race={race}>
      <Star drawing={null} onLap={nothing} />
      <div className={LOWER}>
        <Words
          name={`${race.season} ${race.name}`}
          headline={!ahead ? "The result isn't in yet." : race.date ? `${place}, ${day}.` : `${place} is still to come.`}
          line={ahead ? `${starts}The race goes on the flag after the finish.` : `The race was on ${day}. It goes on the flag once the result is in.`}
          said={said}
          onHide={hide}
        />
        <RaceAsk {...box} />
      </div>
    </Fold>
  );
}

/** "3 days and 4 hours", then "4 hours and 12 minutes", then "12 minutes". */
function told({ days, hours, minutes }: Countdown): string {
  const n = (v: number, what: string) => `${v} ${what}${v === 1 ? "" : "s"}`;
  if (days) return hours ? `${n(days, "day")} and ${n(hours, "hour")}` : n(days, "day");
  if (hours) return minutes ? `${n(hours, "hour")} and ${n(minutes, "minute")}` : n(hours, "hour");
  return minutes ? n(minutes, "minute") : "less than a minute";
}

/** "Sunday at 5:00 AM", on the reader's clock. */
function clock(date: string, time: string): string {
  const start = new Date(raceStart(date, time));
  const day = start.toLocaleDateString("en", { weekday: "long" });
  return `${day} at ${start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function TryAgain({ busy, onClick }: { busy: boolean; onClick: () => void }) {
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

function NoSuchRace() {
  return (
    <Waiting headline="Race not found." line="There's no race at this address.">
      <Link
        href="/races"
        className="mt-1 inline-flex min-h-11 items-center text-[16px] font-semibold underline decoration-map-line underline-offset-4 hover:decoration-map-ink"
      >
        See every race
      </Link>
    </Waiting>
  );
}
