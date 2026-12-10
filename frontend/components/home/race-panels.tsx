"use client";

import { useMemo, useRef } from "react";
import { ChampionshipChart, LineSwatch, dashedDriverRefs } from "@/components/championship-chart";
import { gsap, respectsReducedMotion, useGSAP } from "@/lib/gsap";
import { raceStartInstant, raceWeekName, splitStartText, startInZone, weekendZone } from "@/lib/home";
import type { BriefingLine, SessionSlot, TitleFightPicture } from "@/lib/schemas/briefing";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import type { DriverProgression } from "@/lib/schemas/standings";
import { readerTimeZone } from "@/lib/time-zone";
import { cn } from "@/lib/utils";
import { CircuitOutline, circuitLine } from "./heroes";
import { caps, CountdownBoxes, Panel } from "./parts";

// ── The next race ────────────────────────────────────────────────────────────

/**
 * NEXT RACE: its round, name, circuit line, LIGHTS OUT IN with the countdown, the local start and the outline. The
 * name is the hero's two lines at panel size ("Hungarian" over "Grand Prix", "Abu Dhabi" over "The season finale"),
 * so a name like "Hungarian" still reads as its race. The panel sizes itself by its own width (a size container):
 * from 760px, under TEAM RADIO on a desktop, the outline, the name and the countdown sit in one row; narrower, the
 * countdown goes under them (from 700px a one-word name like "AUSTRALIAN" ran into it at about 1305 to 1340px wide).
 * Stretched to end level with the column beside it, the row stays in the middle.
 */
export function NextRacePanel({ race, total }: { race: RaceCalendarItem; total: number }) {
  const start = raceStartInstant(race.date, race.time);
  const { name, sub } = raceWeekName(race.name, { round: race.round, of: total });
  return (
    <Panel title="NEXT RACE" subtitle={`ROUND ${race.round} OF ${total}`} titleId="next-race-heading">
      <div className="@container flex flex-1 flex-col justify-center">
        <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-4 gap-y-5 px-4 pt-5 pb-6 md:gap-x-6 md:px-6 @min-[560px]:grid-cols-[150px_minmax(0,1fr)] @min-[760px]:grid-cols-[120px_minmax(0,1fr)_auto] @min-[760px]:py-6">
          <div className="w-full">
            <CircuitOutline circuit={race.circuit.name} duration={2} />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className="flex flex-col font-display leading-none font-extrabold italic text-pw-strong">
              <span className="text-[36px] md:text-[48px]">{caps(name)}</span>
              {/* A space between the two lines, so the name reads "ABU DHABI THE SEASON FINALE" */}{" "}
              <span className="mt-1 text-[18px] text-pw-text md:text-[22px]">{caps(sub)}</span>
            </p>
            <p className="font-display text-[14px] font-semibold tracking-[0.06em] text-pw-muted md:text-[15px]">
              {circuitLine(race.circuit.name)}
            </p>
          </div>
          <div className="col-span-2 flex flex-col gap-3 @min-[760px]:col-span-1">
            {start ? (
              <>
                <CountdownBoxes start={start.toISOString()} />
                <p className="font-display text-[16px] font-semibold tracking-[0.04em] text-pw-text">
                  {startInZone(start, readerTimeZone() ?? undefined)}
                </p>
              </>
            ) : (
              <p className="max-w-[328px] font-body text-[15px] text-pw-muted">
                The start time isn&apos;t out yet. The countdown starts once the calendar has it.
              </p>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}

/**
 * With no race ahead on file: the engineer's NEXT SEASON line, or what's coming. Stretched to end level with the column
 * beside it, the words stay in the middle, as the next race's do.
 */
export function NextSeasonPanel({ line }: { line: BriefingLine | undefined }) {
  return (
    <Panel title="NEXT SEASON" titleId="next-race-heading">
      <div className="flex flex-1 flex-col justify-center gap-2 px-4 py-6 md:px-6">
        <p className="font-body text-[18px] leading-snug font-semibold text-pw-text md:text-[20px]">
          {line?.call ?? "The next calendar isn't in yet. Its first race shows here once it is."}
        </p>
        {line && <p className="font-body text-[15px] leading-relaxed text-pw-muted">{line.detail}</p>}
      </div>
    </Panel>
  );
}

/**
 * The next race's place while the calendar loads, or when it didn't: it says why (DESIGN.md, Empty states), and fills
 * the space under TEAM RADIO as the next race would. Never NEXT SEASON: a calendar that didn't load says nothing of
 * what's ahead.
 */
export function NextRacePending({ failed }: { failed: boolean }) {
  return (
    <Panel title="NEXT RACE" titleId="next-race-heading">
      <div className="flex flex-1 flex-col justify-center px-4 py-6 md:px-6">
        <p className="font-body text-[15px] text-pw-muted">
          {failed
            ? "The next race didn't load. It comes back on the next refresh, or on the Races page."
            : "Loading the next race…"}
        </p>
      </div>
    </Panel>
  );
}

// ── Race week: the sessions ──────────────────────────────────────────────────

/**
 * A session's tag as the page can still stand by it. Past the briefing's validUntil a LIVE session may have ended
 * and the NEXT one started, while DONE stays true: a session that has ended stays ended.
 */
function shownState(state: SessionSlot["state"], stale: boolean): SessionSlot["state"] {
  return stale && (state === "live" || state === "next") ? "later" : state;
}

/**
 * BEFORE THE RACE: the weekend's timetable, a row per session with its day, name, NEXT, LIVE or DONE from the briefing,
 * and its local time. The race's row stands out as the drivers' table's leader does (a raised row, a bigger name, its
 * time in white), its day in the race week's `red-text`, and a session that's done steps back to muted. A list, so no
 * session sits alone on a row. On a phone the day goes over the name, so "SPRINT QUALIFYING" keeps the room it needs
 * beside its tag and time; from 768px the day is a column of its own. Stretched to end level with the column beside
 * it, the rows share the extra height (and a weekend with no times yet keeps its words in the middle).
 */
export function Weekend({ sessions, stale }: { sessions: SessionSlot[]; stale: boolean }) {
  // One zone for the whole weekend, else (across a clock change) each time names its own
  const zone = weekendZone(sessions);
  return (
    <Panel
      id="weekend"
      title={stale ? "BEFORE THE RACE · UPDATING" : "BEFORE THE RACE"}
      subtitle={zone ? `ALL TIMES ${zone}` : null}
      titleId="weekend-heading"
      className="scroll-mt-4"
    >
      {sessions.length === 0 ? (
        <p className="flex flex-1 flex-col justify-center px-4 py-6 font-body text-[15px] text-pw-muted md:px-6">
          The session times aren&apos;t out yet. They show here once the calendar has them.
        </p>
      ) : (
        <ol className="flex grow flex-col">
          {sessions.map((s) => {
            const parts = splitStartText(s.startText);
            const state = shownState(s.state, stale);
            const race = s.name === "race";
            return (
              <li
                key={s.name}
                className={cn(
                  "flex grow items-center gap-3 border-t border-pw-rule px-4 py-2.5 first:border-t-0 md:gap-4 md:px-6 md:py-1.5",
                  race ? "min-h-[76px] bg-pw-raised md:min-h-[68px]" : "min-h-[60px] md:min-h-[52px]",
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 md:flex-row md:items-center md:gap-4">
                  <span
                    className={cn(
                      "font-display text-[13px] font-bold tracking-[0.08em] md:w-[92px] md:shrink-0 md:text-[14px]",
                      race ? "text-pw-red-text" : "text-pw-muted",
                    )}
                  >
                    {caps(parts?.day ?? s.date)}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 font-display leading-tight font-extrabold break-words italic",
                      race ? "text-[28px] md:text-[32px]" : "text-[20px] md:text-[22px]",
                      state === "done" ? "text-pw-muted" : "text-pw-strong",
                    )}
                  >
                    {caps(s.label)}
                  </span>
                </span>
                <SessionTag state={state} />
                <span
                  className={cn(
                    "shrink-0 text-right font-num",
                    race
                      ? "text-[19px] font-bold text-pw-strong md:text-[21px]"
                      : "text-[17px] font-semibold text-pw-secondary md:text-[18px]",
                  )}
                >
                  {parts ? (zone ? parts.time : `${parts.time} ${parts.zone}`) : "Time to be confirmed"}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

function SessionTag({ state }: { state: SessionSlot["state"] }) {
  if (state === "live") return <LiveTag />;
  if (state === "next") {
    return (
      <span className="slant inline-flex h-6 items-center bg-pw-strong px-2.5 font-display text-[13px] font-bold tracking-[0.1em] text-pw-ground [--slant:5px]">
        NEXT
      </span>
    );
  }
  if (state === "done") {
    return <span className="font-display text-[13px] font-bold tracking-[0.1em] text-pw-muted">DONE</span>;
  }
  return null;
}

/**
 * Shown only while a session runs (its start to its scheduled end) and the briefing saying so is in date: a filled
 * red tag (DESIGN.md: red fills tags; white on it is 5.29:1), its white dot pulsing unless motion is reduced.
 */
function LiveTag() {
  const scope = useRef<HTMLSpanElement>(null);
  useGSAP(
    () => {
      if (respectsReducedMotion()) return;
      gsap.to("[data-dot]", { opacity: 0.35, duration: 1, ease: "pitwall-pulse", repeat: -1 });
    },
    { scope },
  );
  return (
    <span
      ref={scope}
      className="slant inline-flex h-6 items-center gap-1.5 bg-pw-red px-2.5 font-display text-[13px] font-bold tracking-[0.1em] text-pw-strong [--slant:5px]"
    >
      <span data-dot aria-hidden="true" className="h-2 w-2 rounded-full bg-pw-strong" />
      LIVE
    </span>
  );
}

// ── The off-season: the title fight ──────────────────────────────────────────

/** The briefing's drivers in the shape the standings chart reads. */
function toProgressions(picture: TitleFightPicture): DriverProgression[] {
  return picture.drivers.map((d) => ({
    driver_ref: d.driverRef,
    surname: d.surname,
    constructor_ref: d.constructorRef ?? "",
    rounds: d.rounds,
    points: d.points,
  }));
}

/**
 * The title fight, round by round, under the final table (his answer, Dec 2): the lines draw in 2.4s (the one
 * motion kept on the homepage), and the points are there from the start. With no drivers the API couldn't draw it
 * true to the standings, so the panel says why.
 */
export function TitleFightPanel({ picture }: { picture: TitleFightPicture }) {
  return (
    <Panel title="THE TITLE FIGHT" subtitle={`ROUND BY ROUND · ${picture.season}`} titleId="title-fight-heading">
      {/* Stretched to end level with the column beside it, the chart takes the height (at least 240px) */}
      <div className="flex flex-1 flex-col gap-4 px-4 pt-4 pb-6 md:px-6">
        {picture.drivers.length === 0 ? (
          <p className="font-body text-[15px] text-pw-muted">
            {picture.afterRound < 1
              ? "The chart starts once round 1 has a result."
              : "The round-by-round chart isn't ready yet. It comes back once the data catches up."}
          </p>
        ) : (
          <TitleFightChart picture={picture} />
        )}
      </div>
    </Panel>
  );
}

function TitleFightChart({ picture }: { picture: TitleFightPicture }) {
  // One copy per answer: the page re-renders while it asks again in the background, and a new copy each time
  // would restart the lines' draw. An answer with the same title fight keeps its picture (TanStack's sharing).
  const progressions = useMemo(() => toProgressions(picture), [picture]);
  const dashed = dashedDriverRefs(progressions);
  return (
    <>
      <ChampionshipChart progressions={progressions} compact drawSeconds={2.4} hideLegend fillHeight />
      <ol aria-label={`Points after round ${picture.afterRound}`} className="flex flex-wrap gap-x-5 gap-y-2">
        {/* Each driver's points carry their line's legend mark, so a number matches its line */}
        {picture.drivers.map((d) => (
          <li key={d.driverRef} className="flex items-center gap-2 font-num text-[15px] font-semibold text-pw-text">
            <LineSwatch teamRef={d.constructorRef ?? ""} dash={dashed.has(d.driverRef)} />
            {d.code ?? d.surname.slice(0, 3).toUpperCase()} {d.points.at(-1) ?? 0}
          </li>
        ))}
      </ol>
    </>
  );
}
