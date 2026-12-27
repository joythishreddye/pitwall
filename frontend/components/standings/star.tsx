"use client";

import { memo, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRoom } from "@/lib/hooks/use-room";
import { airOf, layoutOf, type Air, type Layout, type Line } from "@/lib/standings/air";
import { Rewind } from "@/lib/standings/rewind";
import { ordinal } from "@/lib/race/story";
import { count, type Season, type Standing } from "@/lib/standings/season";
import { cn } from "@/lib/utils";
import { SideCar } from "./drawings";
import { Names } from "./names";
import { Scale } from "./scale";

/** What's on a driver: a mouse, or the keys, on his name beside the car or on the link to his page */
export type By = "pointer" | "keys";

/** What the page is showing of a season, and what a hand can do to it. */
export interface Hand {
  season: Season;
  /** The race it's on, counted from 0 */
  race: number;
  shown: Standing;
  /** Whoever the keys are on, whose name has the focus when it's one of the names */
  keys: string | null;
  /** The driver he picked, whose name stays marked */
  chosen: string | null;
  /** Somebody else for as long as the hand is on them; null when it leaves */
  look: (ref: string | null, by: By) => void;
  choose: (ref: string) => void;
  toRace: (race: number) => void;
  /** Escape: nobody picked */
  letGo: () => void;
  address: (ref: string) => string;
}

/**
 * What a link about the driver shown carries: while the keys are on it he stays, whatever a mouse goes by, since the link
 * is about whoever is shown.
 */
export const staysHis = (hand: Hand) => ({
  "data-his-name": "",
  onFocus: (e: React.FocusEvent) => {
    if (e.currentTarget.matches(":focus-visible")) hand.look(hand.shown.driver.ref, "keys");
  },
  onBlur: (e: React.FocusEvent) => {
    if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest("[data-his-name]"))) hand.look(null, "keys");
  },
});

/** How long each line takes to start after the one before it, in ms */
const APART_MS = 46;

/**
 * The page's star: a car in the air of a wind tunnel, one line for each driver, and the season on a scale under it. A
 * hand pulls the car or the scale and the season runs (lib/standings/rewind.ts). With no season there's only the car.
 * `afresh` counts how often the open season was pressed again.
 */
export function Star({ hand, afresh = 0 }: { hand: Hand | null; afresh?: number }) {
  const stage = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const rewind = useRef<Rewind | null>(null);
  const room = useRoom(art);
  const season = hand?.season ?? null;
  const air = useMemo(() => (room && room.width > 20 && room.height > 20 ? airOf(season?.drivers.length ?? 0, room) : null), [room, season]);
  const layout = room ? layoutOf(room.window) : "wide";
  // The lines draw in once a season, until they're done or a hand comes
  const [drawn, setDrawn] = useState<number | null>(null);
  // What the last move left unsaid to a reader: the race a button beside the scale or the open season went to, or how he stood once the keys on
  // his name moved the season. The scale and a name each say their own.
  const [told, setTold] = useState<{ year: number; by: "button" | "name" } | null>(null);
  const [begun, setBegun] = useState(afresh);
  if (begun !== afresh) {
    setBegun(afresh);
    if (season) setTold({ year: season.year, by: "button" });
  }

  const onRace = useEffectEvent((race: number) => hand?.toRace(race));
  const onTap = useEffectEvent((slot: number) => {
    const driver = hand?.season.tables[hand.race].order[slot]?.driver;
    if (driver) hand?.choose(driver.ref);
  });
  const onLetGo = useEffectEvent(() => hand?.look(null, "pointer"));
  const onTouch = useEffectEvent(() => {
    setDrawn(season?.year ?? null);
    setTold(null);
  });
  useLayoutEffect(() => {
    if (!stage.current) return;
    const it = new Rewind(stage.current, {
      onRace: (race) => onRace(race),
      onTap: (slot) => onTap(slot),
      onLetGo: () => onLetGo(),
      onTouch: () => onTouch(),
    });
    rewind.current = it;
    return () => {
      rewind.current = null;
      it.destroy();
    };
  }, []);
  const races = season?.races.length ?? 0;
  const run = season?.tables.length ?? 0;
  // A season comes back on the race it was left on, and one with new results stays where the hand has it
  const onSeason = useEffectEvent(() => rewind.current?.show(season?.year ?? null, Math.max(1, races), run, hand?.race ?? 0));
  // Before the season is on the screen, so the first press on it already pulls
  useLayoutEffect(() => onSeason(), [season]);
  // The open season pressed again goes to its end
  const onAfresh = useEffectEvent(() => rewind.current?.go(run - 1));
  useLayoutEffect(() => {
    if (afresh) onAfresh();
  }, [afresh]);
  const around = air?.around;
  useEffect(() => {
    if (around) rewind.current?.size(around);
  }, [around]);

  /** The keys do the same everywhere: left and right a race, up and down a driver. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!hand || e.altKey || e.metaKey || e.ctrlKey || !(e.target instanceof HTMLElement)) return;
    const seat = e.target.closest<HTMLElement>("[data-driver]");
    if (!seat && !e.target.closest("[role=slider]")) return;
    const { tables } = hand.season;
    const ref = seat?.dataset.driver ?? hand.shown.driver.ref;
    const toRace = (to: number) => {
      rewind.current?.go(Math.min(tables.length - 1, Math.max(0, to)));
      if (!seat) return;
      // The names change places, and the focus goes with his (names.tsx)
      hand.look(ref, "keys");
      setTold({ year: hand.season.year, by: "name" });
    };
    const toDriver = (by: number) => {
      const { order } = tables[hand.race];
      const to = Math.min(order.length - 1, Math.max(0, order.findIndex((s) => s.driver.ref === ref) + by));
      stage.current?.querySelector<HTMLElement>(`a[data-slot="${to}"]`)?.focus({ preventScroll: true });
      hand.look(order[to].driver.ref, "keys");
    };
    const does: Record<string, () => void> = {
      ArrowLeft: () => toRace(hand.race - 1),
      ArrowRight: () => toRace(hand.race + 1),
      ArrowUp: () => toDriver(-1),
      ArrowDown: () => toDriver(1),
      Home: () => toRace(0),
      End: () => toRace(tables.length - 1),
      PageDown: () => toRace(hand.race - 3),
      PageUp: () => toRace(hand.race + 3),
      Enter: () => hand.choose(ref),
      " ": () => hand.choose(ref),
      Escape: hand.letGo,
    };
    const act = Object.hasOwn(does, e.key) ? does[e.key] : null;
    if (!act) return;
    e.preventDefault();
    setDrawn(hand.season.year);
    setTold(null);
    act();
  };

  return (
    <div
      ref={stage}
      role={season ? "group" : undefined}
      aria-label={season ? `The ${season.year} championship, race by race` : undefined}
      aria-describedby={season ? "star-keys" : undefined}
      onKeyDown={onKeyDown}
      className="col-span-full row-start-2 grid min-h-0 min-w-0 grid-cols-[var(--rail)_minmax(0,1fr)_var(--rail)] grid-rows-[minmax(0,1fr)_74px] select-none low:grid-rows-[minmax(0,1fr)_64px] max-[1001px]:contents"
    >
      <div
        ref={art}
        data-s="art"
        onPointerOver={(e) => overLine(e, hand)}
        onPointerLeave={() => hand?.look(null, "pointer")}
        className={cn(
          "relative col-start-2 row-start-1 min-h-0 min-w-0 touch-pan-y touch-pinch-zoom [-webkit-tap-highlight-color:transparent] max-[1001px]:col-start-1 max-[1001px]:row-start-auto max-[1001px]:order-3 max-[760px]:min-h-40",
          season && "cursor-grab data-pulling:cursor-grabbing",
        )}
      >
        {/* The wheels are found by name as soon as the page is up, before the car has a size */}
        <svg viewBox={air ? `0 0 ${air.width} ${air.height}` : undefined} aria-hidden="true" className={cn("absolute inset-0 size-full overflow-visible", !air && "invisible")}>
          {air && hand ? (
            <Airflow
              key={hand.season.year}
              air={air}
              layout={layout}
              shown={hand.season.tables[hand.race].order.indexOf(hand.shown)}
              writing={drawn !== hand.season.year}
              onWritten={() => setDrawn(hand.season.year)}
            />
          ) : null}
          <g transform={air?.car} className="pointer-events-none">
            <SideCar front="front" back="back" />
            {hand ? <Lettering code={hand.shown.driver.code} /> : null}
          </g>
        </svg>
      </div>
      {hand ? <Names hand={hand} /> : null}
      <Scale
        hand={hand}
        step={(by) => {
          if (!hand) return;
          rewind.current?.go(hand.race + by);
          setTold({ year: hand.season.year, by: "button" });
        }}
      />
      <p role="status" className="sr-only">
        {hand && told?.year === hand.season.year ? (told.by === "button" ? raceTold(hand) : driverTold(hand)) : ""}
      </p>
      <p id="star-keys" className="sr-only">
        Left and right arrows go to the race before or after, up and down to the driver before or after. Enter keeps a driver, Escape lets go.
        The full standings follow.
      </p>
    </div>
  );
}

const raceTold = ({ season, race }: Hand) => `${season.races[race].name}. ${season.tables[race].headline.join(" ")}`;
/** Of the driver the keys are on, whoever a mouse is on by then */
const driverTold = ({ season, race, keys }: Hand) => {
  const his = season.tables[race].order.find((s) => s.driver.ref === keys);
  return his ? `After ${season.races[race].where}, ${his.driver.last}: ${his.place === null ? "yet to race" : `${ordinal(his.place)}, ${count(his.points, "point")}`}.` : "";
};

function overLine(e: React.PointerEvent, hand: Hand | null) {
  if (!hand || e.pointerType === "touch" || e.buttons || !(e.target instanceof Element)) return;
  const line = e.target.closest<SVGElement>("[data-slot]");
  const driver = line && hand.season.tables[hand.race].order[Number(line.dataset.slot)]?.driver;
  hand.look(driver ? driver.ref : null, "pointer");
}

/** His letters on the car's side, the right way round on a car that's turned. */
function Lettering({ code }: { code: string }) {
  return (
    <g transform="translate(1324 0) scale(-1 1)" fill="none">
      <text
        transform="translate(662 224) skewX(-12)"
        fill="#E9ECEC"
        textAnchor="middle"
        className="font-display text-[63px] leading-none font-extrabold tracking-[-1.7px]"
      >
        {code}
      </text>
      <path d="M591 229L733 229" stroke="var(--paint)" strokeWidth="2.8" />
      <path d="M583 228L592 216M738 228L747 216" stroke="#E1E5E5" strokeWidth="2" />
    </g>
  );
}

const INK = "var(--color-map-ink)";
/** How thick each part of a line is, in px. A line is an ink core between grey ones; the one shown takes his team's colour. */
const STROKES = {
  wide: { grey: 0.62, core: 1.05, shown: 2.9, edge: 4.9, glint: 0.9, tap: 11, apart: 2.15, dot: 3.9, ring: 1.3, ringShown: 2, far: true, heart: true },
  tablet: { grey: 0.5, core: 0.85, shown: 2.9, edge: 4.9, glint: 0.9, tap: 11, apart: 1.55, dot: 3.9, ring: 1.3, ringShown: 2, far: true, heart: true },
  phone: { grey: 0.39, core: 0.68, shown: 1.9, edge: 3.5, glint: 0.6, tap: 7, apart: 1.05, dot: 1.8, ring: 1, ringShown: 1.25, far: false, heart: false },
} satisfies Record<Layout, object>;

/** Every driver's line. They draw themselves in, one after another, when a season arrives. */
const Airflow = memo(function Airflow({ air, layout, shown, writing, onWritten }: {
  air: Air;
  layout: Layout;
  shown: number;
  writing: boolean;
  onWritten: () => void;
}) {
  const last = air.lines.length - 1;
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {air.lines.map((line, slot) => (
        <AirLine key={slot} slot={slot} line={line} layout={layout} shown={slot === shown} writing={writing} onWritten={slot === last ? onWritten : undefined} />
      ))}
    </g>
  );
});

const WRITING =
  "motion-safe:animate-map-draw motion-safe:[animation-delay:var(--delay)] motion-safe:[stroke-dasharray:1] motion-safe:[stroke-dashoffset:var(--from)]";

const AirLine = memo(function AirLine({ slot, line, layout, shown, writing, onWritten }: {
  slot: number;
  line: Line;
  layout: Layout;
  shown: boolean;
  writing: boolean;
  onWritten?: () => void;
}) {
  const s = STROKES[layout];
  const { d } = line;
  const drawing = { d, pathLength: 1, className: writing ? WRITING : undefined };
  const greys = s.far ? [-1.92, -1, 1, 1.92] : [-1, 1];
  return (
    // Both sides are drawn from the names in to the car: a line at the left begins at its name, one at the right ends there
    <g data-slot={slot} style={{ "--delay": `${slot * APART_MS}ms`, "--from": line.left ? 1 : -1 } as React.CSSProperties}>
      <g stroke={shown ? "#636B71" : "#9DA5AB"} strokeWidth={s.grey} className="pointer-events-none">
        {greys.map((by) => (
          <path key={by} {...drawing} transform={`translate(0 ${by * s.apart})`} />
        ))}
      </g>
      {shown ? <path {...drawing} stroke={INK} strokeWidth={s.edge} className={cn("pointer-events-none", drawing.className)} /> : null}
      <path
        {...drawing}
        onAnimationEnd={onWritten}
        stroke={shown ? "var(--paint)" : "#25292E"}
        strokeWidth={shown ? s.shown : s.core}
        className={cn("pointer-events-none", drawing.className)}
      />
      {/* Once the line is drawn, which it is from the start with reduced motion */}
      {shown ? (
        <path data-glint="" d={d} stroke="#FFFFFF" strokeWidth={s.glint} strokeDasharray="3 43" opacity="0.75" className={cn("pointer-events-none", writing && "motion-safe:invisible")} />
      ) : null}
      <path d={d} stroke="transparent" strokeWidth={s.tap} className="[pointer-events:stroke]" />
      <circle
        cx={line.x}
        cy={line.y}
        r={s.dot}
        fill={shown ? "var(--paint)" : "var(--color-map-chalk)"}
        stroke={INK}
        strokeWidth={shown ? s.ringShown : s.ring}
        className="pointer-events-none"
      />
      {s.heart ? <circle cx={line.x} cy={line.y} r="1.5" fill={INK} className="pointer-events-none" /> : null}
    </g>
  );
});
