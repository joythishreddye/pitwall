"use client";

import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { compareAddress, type Pair } from "@/lib/compare/address";
import { NAME_PX, roomOf, SECTOR, type Room } from "@/lib/compare/room";
import { onHisName, Scales, type View, type Weights } from "@/lib/compare/scales";
import { pairWords, tipOf, type Racer, type Two } from "@/lib/compare/words";
import { getTeamHexColor } from "@/lib/constants/teams";
import { formatPoints } from "@/lib/format";
import { useRoom } from "@/lib/hooks/use-room";
import { ordinal } from "@/lib/race/story";
import { displayFont, widthOf } from "@/lib/races/measure";
import { count, fullName, type Season } from "@/lib/standings/season";
import { cn } from "@/lib/utils";

/** A season on the scales, and what a hand has done to it */
export interface Weighing {
  season: Season;
  racers: Racer[];
  /** The two the address asks for */
  on: Two;
  view: View;
  pairOf: (two: Two) => Pair;
}

/** The scales before there's a season: about as many drivers and races as one has */
const BARE = { drivers: 22, races: 24, most: 25 };

/** How far apart the rail's neighbours have to be for no two names to touch. */
function namesApart(racers: Racer[]): number {
  const wide = racers.map(({ driver }) => widthOf(driver.last, `600 ${NAME_PX}px ${displayFont()}`));
  return Math.max(0, ...wide.slice(1).map((w, i) => (w + wide[i]) / 2)) + 4;
}

/** A driver's points after the races on the weights, which a hand on the dial takes back */
const pointsNow = ({ after }: Racer, { weighed }: View) => after[weighed - 1] ?? 0;

function weightsOf(season: Season, racers: Racer[]): Weights {
  return {
    year: season.year,
    loads: racers.map(({ driver, after, gains, ended, there }) => ({
      ref: driver.ref,
      colour: getTeamHexColor(driver.team),
      after,
      gains,
      won: ended.map((e) => e === "1"),
      raced: there,
    })),
    races: season.races.map(({ label, day }) => ({ label, day })),
    run: season.tables.length,
    tip: ([left, right]) => tipOf(season, racers[left], racers[right]),
  };
}

/**
 * The page's star: a balance over a rail of every driver's season, each a weight with one disc a race. A hand pulls two
 * onto it and runs down the dial between them (lib/compare/scales.ts). With no season the balance is bare.
 */
export function Board({ weighing, waiting = false, onView }: {
  weighing: Weighing | null;
  /** A season is on its way */
  waiting?: boolean;
  onView: (view: View) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const scales = useRef<Scales | null>(null);
  const size = useRoom(stage);
  const { season = null, racers = null } = weighing ?? {};
  const weights = useMemo(() => (season && racers ? weightsOf(season, racers) : null), [season, racers]);
  const room = useMemo(() => {
    if (!size || size.width < 100) return null;
    const most = Math.max(1, ...(weights?.loads.flatMap((l) => l.gains) ?? []));
    const shape = weights && racers ? { drivers: racers.length, races: weights.races.length, most, names: namesApart(racers) } : BARE;
    return roomOf(size.width, size.height, shape, size.window);
  }, [size, weights, racers]);

  // The scales hear of a new season or pair before the next frame: one more word of the old one would be taken for the new
  const told = useEffectEvent((view: View) => onView(view));
  useLayoutEffect(() => {
    if (!stage.current) return;
    const it = new Scales(stage.current, (view) => told(view));
    scales.current = it;
    return () => {
      scales.current = null;
      it.destroy();
    };
  }, []);
  const [left, right] = weighing?.on ?? [0, 1];
  const lay = useEffectEvent(() => {
    if (room) scales.current?.lay(room, weights, [left, right]);
  });
  useLayoutEffect(() => lay(), [room, weights]);
  // Only when the address changes: the two a visitor has up outlive new results, and what's asked here hasn't heard of them yet
  const hang = useEffectEvent((two: Two) => {
    if (weights) scales.current?.hang(two);
  });
  useLayoutEffect(() => hang([left, right]), [left, right]);

  return (
    <div className="relative flex min-w-0 flex-auto flex-col max-[1181px]:flex-none">
      <div
        ref={stage}
        role="group"
        aria-label={season ? `The ${season.year} championship as a balance` : undefined}
        className="relative -mt-11 min-h-[470px] flex-auto touch-pan-y touch-pinch-zoom select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] max-[1181px]:mt-0 max-[1181px]:h-[560px] max-[1181px]:flex-none max-[761px]:h-[452px] max-[761px]:min-h-0"
      >
        <canvas aria-hidden="true" className="absolute inset-0 block size-full" />
        {weighing && room ? <Controls weighing={weighing} room={room} scales={scales} /> : null}
      </div>
      {weighing && room ? (
        <Notes weighing={weighing} room={room} />
      ) : weighing || waiting ? (
        // On a small screen the notes stand over the words: their room is kept, so the words stay put when the season comes
        <div aria-hidden="true" className="hidden h-[39px] max-[1181px]:block" />
      ) : null}
    </div>
  );
}

/** What the canvas shows, for the keys and a screen reader; the pointer goes to the canvas under it. */
function Controls({ weighing, room, scales }: { weighing: Weighing; room: Room; scales: React.RefObject<Scales | null> }) {
  const { season, racers, view, pairOf } = weighing;
  const [a, b] = [racers[view.on[0]], racers[view.on[1]]];
  const run = season.tables.length;
  const now = pairWords(season, a, b, view.race ?? run);
  const half = room.dial.last * Math.sin(SECTOR);
  // The rail is one stop for Tab, and the arrow keys go through it: it's where the focus is, else whoever the words are about
  const [focused, setFocused] = useState<string | null>(null);
  const here = racers.findIndex(({ driver }) => driver.ref === focused);
  const stop = here < 0 ? (view.who ?? view.on[0]) : here;

  const onDial = (e: React.KeyboardEvent) => {
    const at = scales.current?.atRace ?? run;
    const to: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowRight: at + 1,
      ArrowUp: at - 1,
      ArrowLeft: at - 1,
      PageDown: at + 5,
      PageUp: at - 5,
      Home: 0,
      End: run,
    };
    if (e.altKey || e.metaKey || e.ctrlKey || !Object.hasOwn(to, e.key)) return;
    e.preventDefault();
    scales.current?.runTo(to[e.key]);
  };
  const onRail = (e: React.KeyboardEvent) => {
    const link = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("[data-i]") : null;
    if (!link || e.altKey || e.metaKey || e.ctrlKey) return;
    const i = Number(link.dataset.i);
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      scales.current?.weigh(i);
      return;
    }
    // Up and down go to the row there, when there is one; the last of a row may have nobody under him, and goes to the last
    const { per, rows } = room;
    const row = Math.floor(i / per);
    const to: Record<string, number> = {
      ArrowRight: i + 1,
      ArrowLeft: i - 1,
      ArrowDown: row < rows - 1 ? i + per : i,
      ArrowUp: row ? i - per : i,
      Home: 0,
      End: racers.length - 1,
    };
    if (!Object.hasOwn(to, e.key)) return;
    e.preventDefault();
    const j = Math.min(racers.length - 1, Math.max(0, to[e.key]));
    e.currentTarget.querySelector<HTMLElement>(`[data-i="${j}"]`)?.focus({ preventScroll: true });
    scales.current?.touch(j, Math.sign(j - i));
  };

  return (
    <>
      <p className="sr-only">
        A balance with a weight for each of two drivers: {fullName(a.driver)} on the left, with {count(pointsNow(a, view), "point")}, and{" "}
        {fullName(b.driver)} on the right, with {count(pointsNow(b, view), "point")}. All {racers.length} drivers hang on a rail below, in championship
        order.
      </p>
      <Side side={0} racer={a} view={view} onPick={() => scales.current?.pickSide(view.on[0])} />
      <div
        role="slider"
        tabIndex={0}
        aria-label="The season, race by race"
        aria-valuemin={0}
        aria-valuemax={run}
        aria-valuenow={view.race ?? run}
        aria-valuetext={`${now.over}. ${now.big}. ${now.under}`}
        onKeyDown={onDial}
        onBlur={() => scales.current?.endRun()}
        style={{ left: room.middle - half, top: room.dial.y - 4, width: 2 * half, height: room.dial.last + 10 }}
        className="pointer-events-none absolute"
      />
      <Side side={1} racer={b} view={view} onPick={() => scales.current?.pickSide(view.on[1])} />
      <ul
        aria-label="Every driver, in championship order. Arrow keys move, Enter hangs a driver on the balance."
        onKeyDown={onRail}
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget)) return;
          setFocused(null);
          if (!onHisName(e.relatedTarget)) scales.current?.touch(null);
        }}
      >
        {racers.map(({ driver }, i) => {
          const up = view.on.includes(i);
          const next: Two = up ? view.on : view.next ? [view.on[0], i] : [i, view.on[1]];
          return (
            <li key={driver.ref}>
              <a
                href={compareAddress(season.year, pairOf(next))}
                data-i={i}
                draggable={false}
                tabIndex={i === stop ? 0 : -1}
                aria-current={up ? "true" : undefined}
                aria-label={`${fullName(driver)}, ${ordinal(driver.place)}, ${count(driver.points, "point")}`}
                onFocus={(e) => {
                  setFocused(driver.ref);
                  if (e.currentTarget.matches(":focus-visible")) scales.current?.touch(i);
                }}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  scales.current?.weigh(i);
                }}
                data-ring-inside=""
                style={{
                  left: room.hooks[i].x - room.pitch / 2,
                  top: room.hooks[i].y,
                  width: room.pitch,
                  height: room.rowHeight - 2,
                  fontSize: room.letters.size,
                }}
                className={cn(
                  "absolute flex items-end justify-center font-display leading-[22px] font-semibold whitespace-nowrap",
                  up || i === view.who ? "text-map-ink" : "text-map-soft",
                )}
              >
                <span className={cn("px-px", i === view.who && "shadow-[0_2px_0_var(--color-map-ink)]")}>{room.letters.name ? driver.last : driver.code}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** One of the two on the scales: his name and points beside his weight. A press has the next driver take his side. */
function Side({ side, racer, view, onPick }: { side: 0 | 1; racer: Racer; view: View; onPick: () => void }) {
  const { driver } = racer;
  const points = pointsNow(racer, view);
  const named = view.named && view.next === side;
  return (
    <button
      type="button"
      data-side={side}
      aria-pressed={named}
      aria-label={`${fullName(driver)}, on the ${side ? "right" : "left"}, ${count(points, "point")}. Press, then pick a driver on the rail to hang here instead.`}
      onClick={onPick}
      className={cn(
        "absolute top-[26%] cursor-pointer font-display text-[30px] leading-none font-extrabold max-[1501px]:text-[26px] max-[1181px]:top-1 max-[1181px]:flex max-[1181px]:items-baseline max-[1181px]:gap-[9px] max-[1181px]:text-[22px] max-[1181px]:after:absolute max-[1181px]:after:-inset-x-1 max-[1181px]:after:-inset-y-2.5 max-[761px]:text-[18px]",
        side ? "right-(--edge) text-right max-[1181px]:flex-row-reverse" : "left-(--edge) text-left",
      )}
    >
      <span className={cn("inline-block", named && "shadow-[0_3px_0_var(--color-map-ink)]")}>{driver.last}</span>
      <span className="mt-0.5 block text-[66px] leading-none tracking-[-.01em] tabular-nums max-[1501px]:text-[54px] max-[1181px]:mt-0 max-[1181px]:text-[28px] max-[761px]:text-[24px]">
        {formatPoints(points)}
      </span>
      <span className="block font-body text-[15px] leading-[1.3] font-medium text-map-soft max-[1181px]:hidden">points</span>
    </button>
  );
}

const Small = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <small className={cn("mt-[3px] block text-[15px] leading-[1.35] font-medium text-map-soft", className)}>{children}</small>
);

/** What a disc is, and the two hints: each beside its thing, or in one line under the scales on a small screen. */
function Notes({ weighing, room }: { weighing: Weighing; room: Room }) {
  const { view, racers } = weighing;
  const { middle, arm, weight, pad, rail, height, width, dial, narrow } = room;
  const first = view.first === null ? null : racers[view.first].driver.last;
  const half = dial.last * Math.sin(SECTOR);
  // Beside a weight on the scales, over the rail
  const beside = narrow ? undefined : { width: Math.floor(middle - arm - weight.width / 2 - pad - 14), bottom: height - rail + 22 };
  return (
    <>
      <p
        style={beside}
        className="pointer-events-none absolute right-(--edge) text-right text-[15px] leading-[1.4] font-medium text-balance text-map-soft max-[1181px]:static max-[1181px]:px-(--edge) max-[1181px]:text-left max-[1181px]:text-[13px] max-[1181px]:leading-[18px]"
      >
        <span className="max-[1181px]:hidden">Each disc is a race, as wide as the points it paid. Black is a win.</span>
        <span className="min-[1181px]:hidden">Each disc is a race, black if he won it.</span>
      </p>
      <div
        style={beside}
        className="pointer-events-none absolute left-(--edge) text-[18px] leading-[1.3] font-semibold text-balance max-[1501px]:text-[16px] max-[1181px]:static max-[1181px]:px-(--edge) max-[1181px]:text-[14px]"
      >
        <p className="max-[1181px]:hidden">
          <span className="whitespace-nowrap">{first ? "Now pick one more" : "Pick two drivers"}</span>
          <Small>{first ? `to put against ${first}.` : "Tap a name, or pull a weight up."}</Small>
        </p>
        <p className="mt-[3px] min-[1181px]:hidden">{first ? `Tap one more, to put against ${first}.` : "Tap two drivers. Swipe the dial to replay it."}</p>
      </div>
      {narrow ? null : (
        <p
          style={{
            width: Math.floor(Math.min(arm - half - weight.width / 2 - 44, 190)),
            right: Math.ceil(width - middle + half + 24),
            // The stage starts 44px up, behind the years
            top: Math.round(dial.y + dial.last * Math.cos(SECTOR) - 74 - 44),
          }}
          className="pointer-events-none absolute text-right text-[18px] leading-[1.3] font-semibold text-balance max-[1501px]:text-[16px] max-[1501px]:whitespace-nowrap"
        >
          <svg
            viewBox="0 0 16 34"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
            className="mr-2.5 inline-block h-[26px] w-3 align-[-7px] max-[1501px]:mr-0 max-[1501px]:mb-1.5 max-[1501px]:ml-auto max-[1501px]:block"
          >
            <path d="M8 1V33M1 8L8 1 15 8M1 26L8 33 15 26" />
          </svg>
          Run down the dial
          <Small className="max-[1501px]:whitespace-normal">to replay their season.</Small>
        </p>
      )}
    </>
  );
}
