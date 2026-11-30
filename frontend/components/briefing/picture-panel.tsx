"use client";

import { useMemo, useRef } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DrawPath } from "@/components/ui/draw-path";
import { ChampionshipChart, LineSwatch, dashedDriverRefs } from "@/components/championship-chart";
import { getCircuitMeta, circuitPaths } from "@/lib/constants/circuits";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { gsap, useGSAP, respectsReducedMotion } from "@/lib/gsap";
import { cn } from "@/lib/utils";
import type {
  Briefing,
  PodiumPicture,
  SessionSlot,
  SessionsPicture,
  TitleFightPicture,
} from "@/lib/schemas/briefing";
import type { DriverProgression } from "@/lib/schemas/standings";
import { FaceTile } from "./face-tile";

interface PicturePanelProps {
  picture: Briefing["picture"];
  phase: Briefing["phase"];
  /**
   * The briefing's validUntil has passed with no newer briefing in, so race week's LIVE and NEXT tags and its race
   * state may be out of date: the picture leaves them out and says it's updating (DESIGN.md).
   */
  stale: boolean;
}

/**
 * The big picture: the next race's countdown and weekend, the latest podium, or the title fight. Beside the
 * briefing (from 1360 px) the podium and the title fight's chart grow to the column's full height, following it as
 * lines open and close, so no empty page sits under them (brief 001; Joythish's pick, Nov 29). Race week's picture
 * is already the tallest, and keeps to its content when open lines carry the briefing past it, as a title fight
 * with no chart keeps to its one line.
 */
export function PicturePanel({ picture, phase, stale }: PicturePanelProps) {
  const grows = picture.kind === "podium" || (picture.kind === "title_fight" && hasChart(picture));
  return (
    <section
      aria-labelledby="picture-heading"
      className={cn("flex flex-col border border-f1-grid bg-f1-dark-2", grows && "min-[1360px]:flex-1")}
    >
      <div className="border-b border-f1-grid px-4 py-3">
        <h2 id="picture-heading" className="font-data text-[11px] uppercase tracking-widest text-f1-text">
          {picture.title}
        </h2>
      </div>
      <div className="flex w-full max-w-[760px] flex-1 flex-col gap-5 p-4 min-[1360px]:max-w-none">
        {picture.kind === "sessions" && <RaceWeek picture={picture} phase={phase} stale={stale} />}
        {picture.kind === "podium" && <Podium picture={picture} />}
        {picture.kind === "title_fight" && <TitleFight picture={picture} />}
      </div>
    </section>
  );
}

// ── Race week ────────────────────────────────────────────────────────────────

/** The first point of an SVG path ("M x y" or "M x,y"), where the lap starts and ends. */
function startPoint(d: string): [number, number] | null {
  const m = /^\s*[Mm]\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(d);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function RaceWeek({ picture, phase, stale }: { picture: SessionsPicture; phase: Briefing["phase"]; stale: boolean }) {
  const key = getCircuitMeta(picture.circuit)?.key;
  const path = key ? circuitPaths[key] : undefined;
  const start = path ? startPoint(path.d) : null;

  return (
    <>
      <p className="text-sm text-f1-muted">{picture.circuit}</p>
      {path && (
        <div className="relative mx-auto aspect-[4/3] w-full max-w-[520px]" aria-hidden="true">
          <DrawPath
            d={path.d}
            viewBox={path.viewBox}
            color="var(--color-f1-muted)"
            strokeWidth={4}
            outlined
            duration={2.4}
            className="absolute inset-0 h-full w-full"
          />
          {start && (
            <svg viewBox={path.viewBox} className="pointer-events-none absolute inset-0 h-full w-full">
              <circle cx={start[0]} cy={start[1]} r={6} className="fill-f1-text" />
            </svg>
          )}
          {start && (
            <span className="absolute bottom-0 left-0 flex items-center gap-1.5 font-data text-[11px] uppercase tracking-widest text-f1-muted">
              <span className="h-2 w-2 rounded-full bg-f1-text" />
              Start / finish
            </span>
          )}
        </div>
      )}
      {/* The countdown runs on the page's own clock, so it stays when the briefing is out of date */}
      {phase === "countdown" ? (
        <Countdown raceStart={picture.raceStart} raceStartText={picture.raceStartText} />
      ) : (
        <div>
          <p className="font-data text-lg font-semibold uppercase tracking-widest text-f1-text">
            {stale ? "Updating" : phase === "under_way" ? "Race under way" : "Results soon"}
          </p>
          <p className="font-data text-xs text-f1-muted">Lights out {picture.raceStartText}</p>
        </div>
      )}
      <Weekend sessions={picture.sessions} stale={stale} />
    </>
  );
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function Countdown({ raceStart, raceStartText }: { raceStart: string; raceStartText: string }) {
  // The API sends an instant ("2026-11-29T16:00:00Z"); the hook takes its date and its zoned time
  const [date, time] = raceStart.split("T");
  const left = useCountdown(date, time);
  const parts = left ?? { days: 0, hours: 0, minutes: 0, seconds: 0 };

  return (
    <div className="flex flex-col gap-1">
      <p className="font-data text-[11px] uppercase tracking-widest text-f1-muted">Lights out in</p>
      <p role="timer" aria-label="Time to the race" className="font-data text-3xl font-bold tabular-nums text-f1-text">
        {pad(parts.days)}D:{pad(parts.hours)}H:{pad(parts.minutes)}M:{pad(parts.seconds)}S
      </p>
      <p className="font-data text-xs text-f1-muted">{raceStartText}</p>
    </div>
  );
}

const SESSION_TAG: Record<SessionSlot["state"], string | null> = {
  done: "Done",
  live: "Live",
  next: "Next",
  later: null,
};

/**
 * A session's tag as the page can still stand by it. Past the briefing's validUntil a LIVE session may have ended
 * and the NEXT one started, while DONE stays true: a session that has ended stays ended.
 */
function shownState(state: SessionSlot["state"], stale: boolean): SessionSlot["state"] {
  return stale && (state === "live" || state === "next") ? "later" : state;
}

function Weekend({ sessions, stale }: { sessions: SessionSlot[]; stale: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-data text-[11px] uppercase tracking-widest text-f1-muted">
        {stale ? "This weekend · Updating" : "This weekend"}
      </h3>
      {sessions.length === 0 ? (
        <p className="text-sm text-f1-muted">
          The session times aren&apos;t out yet. They show here once the calendar has them.
        </p>
      ) : (
        <ul className="flex flex-col">
          {sessions.map((s) => (
            <li
              key={s.name}
              className="flex min-h-10 items-center justify-between gap-3 border-t border-f1-grid py-2 first:border-t-0"
            >
              <span className="text-sm text-f1-text">{s.label}</span>
              <span className="flex items-center gap-3">
                <span className="font-data text-xs text-f1-muted">{s.startText ?? s.date}</span>
                <SessionTag state={shownState(s.state, stale)} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SessionTag({ state }: { state: SessionSlot["state"] }) {
  const tag = SESSION_TAG[state];
  if (!tag) return <span className="w-12" />;
  if (state === "live") return <LiveTag />;
  return (
    <span
      className={
        state === "next"
          ? "w-12 rounded-sm border border-f1-cyan px-1.5 text-center font-data text-[11px] uppercase text-f1-cyan"
          : "w-12 rounded-sm border border-f1-grid px-1.5 text-center font-data text-[11px] uppercase text-f1-muted"
      }
    >
      {tag}
    </span>
  );
}

/**
 * Shown only while a session runs (its start to its scheduled end) and the briefing saying so is in date; the dot
 * pulses unless motion is reduced.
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
    <span ref={scope} className="flex w-12 items-center gap-1.5 font-data text-[11px] uppercase text-f1-green">
      <span data-dot className="h-2 w-2 rounded-full bg-f1-green" />
      Live
    </span>
  );
}

// ── After a race ─────────────────────────────────────────────────────────────

function Podium({ picture }: { picture: PodiumPicture }) {
  return (
    <>
      {/* Beside the briefing the three rows share the column's height, and the faces grow to 96 px to fill them */}
      <ol className="flex flex-col min-[1360px]:flex-1">
        {picture.podium.map((p) => (
          <li
            key={p.driverRef}
            className="flex items-center gap-3 border-t border-f1-grid py-3 first:border-t-0 min-[1360px]:flex-1"
          >
            <span className="w-8 font-data text-lg font-bold text-f1-text">P{p.position}</span>
            <FaceTile
              // F1's 2col photo (206 px) stays sharp at 96 px on a 2x screen, where the 1col one (93 px) blurs
              face={{
                code: p.code,
                headshotUrl: p.headshotUrl?.replace("/1col/", "/2col/") ?? null,
                teamId: p.teamId,
              }}
              size={48}
              // !: the tile's side is an inline style, which only an important rule overrides
              className="min-[1360px]:size-24!"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium text-f1-text">{p.name}</span>
              <span className="truncate text-xs text-f1-muted">{p.team}</span>
            </span>
            <span className="font-data text-xs text-f1-muted">
              {p.grid === 0 ? "From the pit lane" : `From P${p.grid}`}
            </span>
          </li>
        ))}
      </ol>
      <Link
        href={`/races/${picture.raceId}`}
        className="inline-flex min-h-11 w-fit items-center gap-2 rounded-sm border border-f1-grid px-3 font-data text-xs uppercase tracking-widest text-f1-text transition-colors duration-100 hover:bg-f1-dark-3"
      >
        See the full result
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </Link>
    </>
  );
}

// ── Off-season ───────────────────────────────────────────────────────────────

/**
 * Whether the title fight has a chart to draw. The API sends no drivers before a season's first result, and when
 * the chart can't be drawn true to the standings: a round-by-round series that doesn't end on the totals, or none
 * stored (backend/app/briefing/page.py).
 */
function hasChart(picture: TitleFightPicture): boolean {
  return picture.drivers.length > 0;
}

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

function TitleFight({ picture }: { picture: TitleFightPicture }) {
  if (!hasChart(picture)) {
    // Why there's no chart, and when it comes (DESIGN.md: empty states say why and what's coming). Once a round has
    // run, the line names no cause: the API leaves the drivers out for more than one reason
    return (
      <p className="text-sm text-f1-muted">
        {picture.afterRound < 1
          ? "The chart starts once round 1 has a result."
          : "The round-by-round chart isn't ready yet. It comes back once the data catches up."}
      </p>
    );
  }
  return <TitleFightChart picture={picture} />;
}

function TitleFightChart({ picture }: { picture: TitleFightPicture }) {
  // One copy per answer: the page re-renders while it asks again in the background, and a new copy each time
  // would restart the lines' draw. An answer with the same title fight keeps its picture (TanStack's sharing).
  const progressions = useMemo(() => toProgressions(picture), [picture]);
  const dashed = dashedDriverRefs(progressions);
  return (
    <>
      {/* The lines draw in 2.4 s; the points below are there from the start (DESIGN.md, Motion) */}
      <ChampionshipChart progressions={progressions} compact drawSeconds={2.4} fillHeight />
      <div className="flex flex-col gap-2">
        <h3 className="font-data text-[11px] uppercase tracking-widest text-f1-muted">
          After round {picture.afterRound}
        </h3>
        <ol className="flex flex-wrap gap-x-5 gap-y-1">
          {/* Each driver's points carry their line's legend mark, so a number matches its line (his pick, Nov 29) */}
          {picture.drivers.map((d) => (
            <li key={d.driverRef} className="flex items-center gap-1.5 font-data text-xs text-f1-text">
              <LineSwatch teamRef={d.constructorRef ?? ""} dash={dashed.has(d.driverRef)} />
              {d.code ?? d.surname.slice(0, 3).toUpperCase()} {d.points.at(-1) ?? 0}
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
