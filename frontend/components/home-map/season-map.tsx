"use client";

import { Fragment, memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { getTeamDarkHexColor, getTeamHexColor } from "@/lib/constants/teams";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { ASK_BOX_ID, countdownBoxes } from "@/lib/home";
import type { PodiumPicture } from "@/lib/schemas/briefing";
import {
  ENTRANCE,
  LENS,
  contourRings,
  NEXT_RACE,
  PHONE_MAX,
  labelTop,
  laptopLayout,
  lensPlace,
  lensRadius,
  lineAt,
  pingAt,
  ringAt,
  medianScale,
  nearestIndex,
  outward,
  phoneLayout,
  phoneOrder,
  scrollLens,
  shortDate,
  shortRace,
  springStep,
  startCell,
  tourAt,
  trackArea,
  trackAt,
  typedAt,
  winTimes,
  trackLine,
  trackQuestion,
  type Box,
  type Cell,
  type LabelSize,
  type MapLayout,
  type MapState,
  type MapTrack,
  type Obstacle,
  type Ring,
} from "@/lib/season-map";

type PodiumSlot = PodiumPicture["podium"][number];

/**
 * What the field measured: its size, each outline's own box and, on a laptop, what sits under the map (the headline's
 * column, the ask box) and each track's label as the lens will show it; `key` says when any of it changed.
 */
interface Geometry {
  width: number;
  height: number;
  top: number;
  bottom: number;
  phone: boolean;
  boxes: Box[];
  below: Obstacle[];
  labels: LabelSize[];
  key: string;
}

interface Lens {
  // Where it is on the map (before it's slid clear of the edges), how fast it's moving (px a second), where it's going
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  // It comes on as an iris: how far its ring has settled in, and how far the night has opened inside it (0 to 1)
  ring: number;
  ap: number;
}

/** One track as drawn: its cell, its race, its index in `tracks` and its outline's own box. */
interface Placed {
  c: Cell;
  t: MapTrack;
  track: number;
  box: Box;
}

/** Everything the two maps draw from, measured once per layout. */
interface Drawing {
  width: number;
  height: number;
  /** The contour rings, widest first, each its width in screen px at the median scale and its strength. */
  rings: Ring[];
  /** The line's width, in screen px at the median scale. */
  lw: number;
  /** How many times the night under the lens is magnified (`magnifyOf`). */
  magnify: number;
  placed: Placed[];
  /** Each cell's place in the entrance's drawing: outward from the lens's track (`outward`). */
  rank: number[];
}

// Each track's line, in screen px at the median scale (its contour rings: contourRings in lib/season-map.ts)
const LINE = 2.2;
// The mouse lens tours the map after this long idle in the off-season; in race week and after a race it goes home
const IDLE_MS = 3500;
// After the entrance the lens holds its race this much longer before the off-season's tour moves on, so the page's
// first picture stays still to be read (critic 5's #5: the tour's first step, the jump from the last round to the
// first, came as the entrance settled, so the lens shut as soon as it had formed)
const HERO_HOLD_MS = 6000;
// A resting mouse or scroll settles the lens on a track after this long
const REST_MS = 300;
// The map's top margin on a laptop
const TOP = 16;
// From this width an open answer takes the headline's place (home-map.tsx's min-[1100px] classes)
const ANSWER_IN_PLACE = 1100;
// The lens follows the mouse only this far round the tracks; a track takes a click this far round its own outline
const AREA_PAD = 24;
const TRACK_PAD = 8;
// A hold on a phone (a tap, keyboard focus, a race name in the answer) outlasts the scroll it causes by this long;
// a smooth scroll to a far track gets longer
const HOLD_MS = 800;
const HOLD_SCROLL_MS = 1600;
// The lens's rim (a chalk band this wide outside its edge, then a thin ink ring) and the air it keeps from the top bar
// and the words under the map (the craft pass, Dec 14: it touched the top bar and bit into the headline); on a laptop
// it keeps less from the window's sides (LENS.side), so a track in the first or last column stays whole in it
const RIM = LENS.rim;
const AIR = LENS.clear;
// How many times the night under the lens is magnified about its centre (LENS: 1, a clear window, since Dec 18)
const magnifyOf = (phone: boolean) => (phone ? LENS.magnifyPhone : LENS.magnify);
// The lens moves on a critically damped spring (stiffness per second): it starts gently and lands without overshoot,
// like something with weight; a phone's keeps up with the scroll
const SPRING = 12;
const SPRING_PHONE = 30;
// The label fades out while the lens moves faster than this (px a second), so names never flicker past on the way,
// and comes back once the lens slows on its track; it goes quickly and comes back a little slower (time constants, ms)
const LABEL_SLOW = 420;
const LABEL_OUT = 30;
const LABEL_IN = 60;
// The label comes in only once the iris is this far open, and the iris shuts for the tour's jump only once the label
// is out, so no line is ever cut at the rim as the lens opens or shuts (critic 5's #6)
const LABEL_OPEN = 0.99;
// The lens comes on as an iris (the entrance, ENTRANCE in lib/season-map.ts): its ring settles in from 94%, and once
// it's mostly there the night opens from the centre; for the tour's jump from the last round to the first it closes
// the other way round, faster (time constants, ms), so it never fades through as a grey ghost
const RING_IN = 70;
const IRIS_IN = 100;
const IRIS_OUT = 45;
const RING_OUT = 35;
const IRIS_AFTER = 0.55;
const RING_AFTER = 0.15;
// The entrance's ping runs out from a track's widest ring to this many times its width before it fades
const PING_REACH = 1.8;
// The label's lines (the e2e suite reads the same ones), and the box every label sits in
const LINES = ":scope > span, :scope > b, :scope > em, :scope > ol > li";
const LABEL_BOX = "px-2 text-center whitespace-nowrap text-white";
// What race week's parked label may say under the race, measured for the lens's size (the live one counts down)
const WEEK_LINES = ["Lights out in 6d 23:59:59", "Race under way", "Result coming in", "Checking for the latest"];

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function measureBoxes(tracks: MapTrack[]): Box[] {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:absolute;visibility:hidden";
  document.body.append(svg);
  const boxes = tracks.map((t) => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", t.d);
    svg.append(p);
    const b = p.getBBox();
    return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, w: b.width, h: b.height };
  });
  svg.remove();
  return boxes;
}

/** An outline's place on screen: centred on its cell, turned and scaled. */
function place(c: Cell, b: Box): string {
  return `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${c.rot}) scale(${c.s.toFixed(4)}) translate(${(-b.cx).toFixed(1)} ${(-b.cy).toFixed(1)})`;
}

/** A width in screen px, in the outline's own units. */
function px(c: Cell, v: number): string {
  return (c.s > 0 ? v / c.s : 0).toFixed(1);
}

/** A value eased toward `to` over time (`tau` ms), landing exactly once it's close. */
function approach(v: number, to: number, dt: number, tau: number): number {
  const next = to + (v - to) * Math.exp(-dt / tau);
  return Math.abs(next - to) < 0.004 ? to : next;
}

/** A label's lines and height, read from the page: each line's reach either side of the label's middle. */
function readLabel(el: HTMLElement, range: Range): LabelSize {
  const box = el.getBoundingClientRect();
  const mid = box.left + box.width / 2;
  const lines = Array.from(el.querySelectorAll<HTMLElement>(LINES), (line) => {
    range.selectNodeContents(line);
    const b = range.getBoundingClientRect();
    return {
      half: Math.max(mid - b.left, b.right - mid) + 3,
      top: line.offsetTop,
      bottom: line.offsetTop + line.offsetHeight,
    };
  });
  return { lines, h: el.offsetHeight };
}

/**
 * Each track's label as the lens will show it, read from the unseen copies (`LabelCopies`): the parked race's from its
 * own copies, as tall and as wide as the widest of them (race week's countdown changes width as it runs).
 */
function readLabels(box: HTMLElement | null, count: number, parked: number | null, range: Range): LabelSize[] {
  if (!box || box.children.length < count) return [];
  const all = Array.from(box.children, (v) => readLabel(v as HTMLElement, range));
  const labels = all.slice(0, count);
  const own = all.slice(count);
  if (parked != null && parked < count && own.length) {
    labels[parked] = own.reduce((a, b) => ({
      h: Math.max(a.h, b.h),
      lines: a.lines.map((l, i) => ({ ...l, half: Math.max(l.half, b.lines[i]?.half ?? 0) })),
    }));
  }
  return labels;
}

/** A measure's numbers to the half px, so the map is laid out again only when something really moved. */
function sizeKey(v: unknown): string {
  return JSON.stringify(v, (_, x) => (typeof x === "number" ? Math.round(x * 2) / 2 : x));
}

// How far a font's capitals sit below the top of its text box, by font (read once each, again when the fonts arrive)
const capInsets = new Map<string, number>();
function capInset(el: Element): number {
  const cs = getComputedStyle(el);
  const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  let inset = capInsets.get(font);
  if (inset == null) {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return 0;
    ctx.font = font;
    const m = ctx.measureText("H");
    inset = Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent);
    capInsets.set(font, inset);
  }
  return inset;
}

/** A parked race's colour in the lens: white for the next race in race week, its winner's after it; none in the off-season. */
function parkedColor(kind: MapState["kind"], t: MapTrack): string | undefined {
  return kind === "week" ? NEXT_RACE : kind === "after" && t.winner ? t.color : undefined;
}

/** A track's line on the day map: ink, or after a race that race's in its winner's darker team colour (read on the light page). */
function dayInk(kind: MapState["kind"], isParked: boolean, t: MapTrack): string {
  return isParked && kind === "after" && t.winner ? getTeamDarkHexColor(t.winner.teamRef) : "var(--color-map-ink)";
}

/**
 * A track in the lens's night: its rings faint in its colour, the line in its colour with a soft bloom and a white
 * core. Every track in the lens is lit, as in his Dec 13 page, so the lens shows the map at night rather than covering
 * it; the track under it (`data-bright`, from the lens's loop) adds the wider bloom, 150ms either way.
 */
function NightTrack({
  c,
  box,
  href,
  color,
  rings,
  lw,
  track,
}: {
  c: Cell;
  box: Box;
  href: string;
  color: string;
  rings: Ring[];
  lw: number;
  track: number;
}) {
  return (
    <g
      data-night={track}
      transform={place(c, box)}
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
      className="group"
    >
      {rings.map(({ w, ink }, i) => (
        <Fragment key={i}>
          <use href={href} stroke={color} strokeOpacity={0.22 * ink} strokeWidth={px(c, w + 0.9)} />
          <use href={href} style={{ stroke: "var(--color-map-night)" }} strokeWidth={px(c, w)} />
        </Fragment>
      ))}
      <g className="opacity-0 transition-opacity duration-150 ease-out group-data-bright:opacity-100">
        <use href={href} style={{ stroke: color }} strokeOpacity={0.06} strokeWidth={px(c, lw * 13)} />
        <use href={href} style={{ stroke: color }} strokeOpacity={0.1} strokeWidth={px(c, lw * 7.5)} />
      </g>
      <use href={href} style={{ stroke: color }} strokeOpacity={0.35} strokeWidth={px(c, lw * 4.2)} />
      <use href={href} style={{ stroke: color }} strokeWidth={px(c, lw * 1.7)} />
      <use href={href} stroke="white" strokeOpacity={0.8} strokeWidth={px(c, lw * 0.45)} />
    </g>
  );
}

/**
 * The day map: every track's contour rings and ink line, and the races the open answer names lit: a thin glow in the
 * race's colour under a heavier line in its team's darker shade (fading in 300ms in the order it names them, 80ms
 * apart once the answer is whole; each as it comes while it streams; out in 200ms). On arrival each line draws in and
 * then its rings ripple out from it, with a ping running past the widest (ENTRANCE); keyed by ring and round, so a new
 * layout moves them without playing it again. The races the engineer's line's driver won light as the line types
 * (`wins`, `data-win`: the line's clock sets `data-win-on` at each one's `data-at`): a glow in the team's colour
 * settling into a heavier line in its darker shade, under the lit races, so an answer's lit race covers a win it
 * names; while an answer lights any races, the wins step back (`data-quiet`). Drawn again only when the layout, the
 * wins or the lit races change.
 */
const DayMap = memo(function DayMap({
  drawing,
  uid,
  parked,
  kind,
  lit,
  litNow,
  wins,
  chars,
}: {
  drawing: Drawing;
  uid: string;
  parked: number | null;
  kind: MapState["kind"];
  lit: number[];
  litNow: boolean;
  /** The tracks the engineer's line's driver won, in round order. */
  wins: number[];
  /** The engineer's line's length: its wins light over its typing. */
  chars: number;
}) {
  const { width, height, rings, lw, placed, rank: drawn } = drawing;
  // The widest ring, which the pings run out from
  const [outer] = rings;
  const rank = new Map(lit.map((t, i) => [t, i]));
  // Each track's place in the map's order, and when each win lights (no sooner than its own line has drawn)
  const kOf = new Map(placed.map((p, k) => [p.track, k]));
  const at = winTimes(
    wins.map((t) => drawn[kOf.get(t) ?? 0] ?? 0),
    chars,
  );
  return (
    <svg aria-hidden="true" className="absolute inset-0 block h-full w-full" viewBox={`0 0 ${width} ${height}`}>
      <defs>
        {placed.map(({ t }) => (
          <path key={t.round} id={`${uid}-t${t.round}`} d={t.d} />
        ))}
      </defs>
      {/* Every track's rings and line, faded back while the open answer lights the races it names, so the map points
          at what the engineer says and only those stand out (critic 5's #3: beside full-strength black lines, Red
          Bull's lit navy read as unlit); they come back when it's put away */}
      <g
        data-day-tracks=""
        data-dim={lit.length ? "" : undefined}
        className="transition-opacity duration-300 ease-out data-dim:opacity-30 motion-reduce:transition-none"
      >
        {/* The entrance's pings, under every ring, so each shows only once it has run out past its track's rings: a
            ring the width of the widest growing out as it fades (its line under a chalk stroke, faded as one), as faint
            as the widest, so it never runs out darker than the ring it leaves */}
        {placed.map(({ c, t, box }, k) => {
          const time = { animationDelay: `${pingAt(drawn[k] ?? k, rings.length)}ms`, animationDuration: `${ENTRANCE.ping}ms` };
          const grow = (w: number) =>
            ({ ...time, "--ping-from": `${px(c, w)}px`, "--ping-to": `${px(c, w + outer.w * (PING_REACH - 1))}px` }) as React.CSSProperties;
          return (
            <g
              key={`ping-${t.round}`}
              transform={place(c, box)}
              fill="none"
              strokeLinejoin="round"
              className="animate-map-ping-fade motion-reduce:hidden"
              style={time}
            >
              <use
                href={`#${uid}-t${t.round}`}
                className="animate-map-ping"
                style={{ ...grow(outer.w + 0.9), stroke: "var(--color-map-line)" }}
                strokeOpacity={outer.ink}
              />
              <use href={`#${uid}-t${t.round}`} className="animate-map-ping" style={{ ...grow(outer.w), stroke: "var(--color-map-chalk)" }} />
            </g>
          );
        })}
        {rings.map(({ w, ink }, i) =>
          placed.map(({ c, t, box }, k) => (
            <g
              key={`${i}-${t.round}`}
              transform={place(c, box)}
              fill="none"
              strokeLinejoin="round"
              className="animate-map-ring motion-reduce:animate-none"
              // The widest ring is first in `rings`: it comes in last
              style={{ animationDelay: `${ringAt(drawn[k] ?? k, rings.length - 1 - i)}ms`, animationDuration: `${ENTRANCE.ring}ms` }}
            >
              <use
                href={`#${uid}-t${t.round}`}
                style={{ stroke: "var(--color-map-line)" }}
                strokeOpacity={ink}
                strokeWidth={px(c, w + 0.9)}
              />
              <use href={`#${uid}-t${t.round}`} style={{ stroke: "var(--color-map-chalk)" }} strokeWidth={px(c, w)} />
            </g>
          )),
        )}
        {placed.map(({ c, t, track, box }, k) => (
          <g key={t.round} transform={place(c, box)} fill="none" strokeLinejoin="round" strokeLinecap="round">
            <path
              d={t.d}
              pathLength={1}
              className="animate-map-draw [stroke-dasharray:1] [stroke-dashoffset:1] motion-reduce:animate-none motion-reduce:[stroke-dashoffset:0]"
              style={{
                stroke: dayInk(kind, track === parked, t),
                animationDelay: `${lineAt(drawn[k] ?? k)}ms`,
                animationDuration: `${ENTRANCE.draw}ms`,
              }}
              strokeWidth={px(c, lw)}
            />
          </g>
        ))}
      </g>
      {/* The champion's wins step back while an answer lights its races, so only the answer's glow; they come back,
          without the entrance, when it's put away (the craft pass, round 3, S3) */}
      <g
        data-wins=""
        data-quiet={lit.length ? "" : undefined}
        className="transition-opacity duration-300 ease-out data-quiet:opacity-0 motion-reduce:transition-none"
      >
        {wins.map((track, i) => {
          const k = kOf.get(track);
          const p = k == null ? undefined : placed[k];
          if (!p?.t.winner) return null;
          const href = `#${uid}-t${p.t.round}`;
          const team = p.t.winner.teamRef;
          return (
            <g
              key={`win-${p.t.round}`}
              data-win={p.t.round}
              data-at={at[i]}
              transform={place(p.c, p.box)}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
              className="group opacity-0 transition-opacity duration-500 ease-out data-win-on:opacity-100 motion-reduce:opacity-100"
            >
              <use
                href={href}
                style={{ stroke: getTeamHexColor(team) }}
                strokeWidth={px(p.c, lw * 5)}
                className="opacity-0 motion-safe:group-data-win-on:animate-map-win-glow"
              />
              <use href={href} style={{ stroke: getTeamDarkHexColor(team) }} strokeWidth={px(p.c, lw * 1.8)} />
            </g>
          );
        })}
      </g>
      {placed.map(({ c, t, track, box }) => {
        const n = rank.get(track);
        const href = `#${uid}-t${t.round}`;
        return (
          <g
            key={`lit-${t.round}`}
            data-lit={n != null ? "" : undefined}
            transform={place(c, box)}
            fill="none"
            strokeLinejoin="round"
            strokeLinecap="round"
            className="opacity-0 transition-opacity duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] data-lit:opacity-100 data-lit:duration-300 motion-safe:data-lit:delay-(--lit-delay)"
            style={{ "--lit-delay": `${litNow ? 0 : (n ?? 0) * 80}ms` } as React.CSSProperties}
          >
            {/* Drawn in the page's own strokes, as a win settles: a thin glow in the race's colour (its winner's team,
                grey for a race not yet run) under a heavier line in the team's darker shade, ink for a race to come
                (critic 4's L3: round 2's night silhouette with its feathered edge read as a dark smudge on a page drawn
                in hairlines) */}
            <use href={href} style={{ stroke: t.color }} strokeOpacity={0.25} strokeWidth={px(c, lw * 4.5)} />
            <use
              href={href}
              style={{ stroke: t.winner ? getTeamDarkHexColor(t.winner.teamRef) : "var(--color-map-ink)" }}
              strokeWidth={px(c, lw * 1.7)}
            />
          </g>
        );
      })}
    </svg>
  );
});

/**
 * The same map at night, shown only inside the lens, at LENS.magnify about its centre (1: clear glass) (the lens's loop
 * writes its clip, the scale's centre, its opacity and which track is bright).
 */
const NightMap = memo(function NightMap({
  drawing,
  uid,
  parked,
  kind,
  svgRef,
}: {
  drawing: Drawing;
  uid: string;
  parked: number | null;
  kind: MapState["kind"];
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const { width, height, rings, lw, magnify, placed } = drawing;
  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      // No CSS transitions: the lens's loop writes its clip and opacity each frame (see the glass below)
      className="absolute inset-0 block h-full w-full transition-none"
      style={{ clipPath: "circle(0px at 50% 50%)", transform: `scale(${magnify})` }}
      viewBox={`0 0 ${width} ${height}`}
    >
      <rect width={width} height={height} style={{ fill: "var(--color-map-night)" }} />
      {placed.map(({ c, t, track, box }) => (
        <NightTrack
          key={t.round}
          c={c}
          box={box}
          href={`#${uid}-t${t.round}`}
          color={(track === parked && parkedColor(kind, t)) || t.color}
          rings={rings}
          lw={lw}
          track={track}
        />
      ))}
    </svg>
  );
});

/** "Lights out in 2d 14:03:22" for the parked race in race week. */
function CountdownLine({ raceStart, phase, stale }: { raceStart: string; phase: string | null; stale: boolean }) {
  const [date, time] = raceStart.split("T");
  const left = useCountdown(date, time ?? null);
  // Past the briefing's validUntil with no fresh one, the race may have ended: the page stops saying it's on
  if (stale) return <>Checking for the latest</>;
  if (phase === "under_way") return <>Race under way</>;
  if (phase === "results_soon") return <>Result coming in</>;
  const [d, h, m, s] = countdownBoxes(left);
  return (
    <span role="timer" aria-label="Time to the race">
      Lights out in {Number(d)}d {h}:{m}:{s}
    </span>
  );
}

function surnameOf(slot: PodiumSlot): string {
  return slot.name.split(" ").slice(-1)[0] || slot.code;
}

/** A team's colour as a short bar before a name, as F1's own graphics do: names stay white, the bar says the team. */
function Tick({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="mr-[7px] inline-block h-[0.74em] w-[3px] rounded-[1px] align-[-0.02em]"
      style={{ backgroundColor: color }}
    />
  );
}

/**
 * What the lens says about a track: its round (and day, for the parked race), the race, and under it the winner (a
 * team tick, the name in white, the team in grey), the day it's run, race week's countdown or the podium. After a
 * click on the track (`cue`) the round line reads "↵ Enter to ask" instead, white with the glyph red.
 */
function LabelLines({
  track,
  parked,
  kind,
  podium,
  countdown,
  cue = false,
}: {
  track: MapTrack;
  parked: boolean;
  kind: MapState["kind"];
  podium: PodiumSlot[];
  /** Race week's line under the parked race (live in the lens, a stand-in when measuring). */
  countdown: React.ReactNode;
  /** A click put this track's question in the ask box, unasked: the round line says Enter asks it. */
  cue?: boolean;
}) {
  return (
    <>
      {/* Both texts in one cell, the unused one unseen, so every label is measured with both and the lens's size never
          depends on the cue (no new line: the label keeps its height). The glyph isn't in Barlow's subset, so it's
          set solid: a fallback font's box can't make the line taller */}
      <span className="grid font-body text-[13px] font-medium text-map-night-text *:col-start-1 *:row-start-1">
        <span data-round="" className={cue ? "invisible" : undefined}>
          {parked && track.day ? `Round ${track.round}, ${shortDate(track.day)}` : `Round ${track.round}`}
        </span>
        <span data-cue="" className={cue ? "text-white" : "invisible"}>
          {/* Enter where a pointer and keyboard are; on a touch screen the ask box's own button, keyboard or not */}
          <span className="pointer-coarse:hidden">
            <span aria-hidden="true" className="leading-none text-pw-red-text">
              ↵
            </span>{" "}
            Enter to ask
          </span>
          <span className="hidden pointer-coarse:inline">
            Tap <span className="text-pw-red-text">Ask</span> to send
          </span>
        </span>
      </span>
      {/* A long name may shrink a little to fit the lens (--fit, from the layout); its line keeps its height */}
      <b className="block font-display text-[length:calc(24px*var(--fit,1))] leading-[25px] font-extrabold">
        {shortRace(track.race)}
      </b>
      {parked && kind === "week" ? (
        <em className="block font-body text-[15px] font-semibold not-italic tabular-nums">{countdown}</em>
      ) : parked && kind === "after" && podium.length ? (
        // The podium as a timing tower: places, ticks and names in line (tabular figures, so the ticks don't step)
        <ol className="mt-1 inline-block text-left font-body text-[15px] leading-[1.3] font-semibold tabular-nums">
          {podium.map((slot) => (
            <li key={slot.position}>
              <i className="mr-2 not-italic text-map-night-text">{slot.position}</i>
              <Tick color={getTeamHexColor(slot.teamId)} />
              {surnameOf(slot)}
            </li>
          ))}
        </ol>
      ) : (
        <em className="block font-body text-[15px] font-semibold not-italic">
          {track.winner ? (
            <>
              <Tick color={track.color} />
              {track.winner.surname}
              <span className="font-medium text-map-night-text">, {track.winner.team}</span>
            </>
          ) : (
            trackLine(track)
          )}
        </em>
      )}
    </>
  );
}

/**
 * Every label the lens may show in this state, drawn unseen so the lens can be sized once to the largest (one lens
 * per window and point of the year). Drawn again only when the tracks, the parked race or the podium change.
 */
const LabelCopies = memo(function LabelCopies({
  tracks,
  parked,
  kind,
  podium,
  boxRef,
}: {
  tracks: MapTrack[];
  parked: number | null;
  kind: MapState["kind"];
  podium: PodiumSlot[];
  boxRef: React.RefObject<HTMLDivElement | null>;
}) {
  const home = parked == null ? null : tracks[parked];
  return (
    <div ref={boxRef} aria-hidden="true" className="pointer-events-none invisible absolute top-0 left-0">
      {tracks.map((t) => (
        <div key={t.round} className={`absolute top-0 left-0 ${LABEL_BOX}`}>
          <LabelLines track={t} parked={false} kind={kind} podium={podium} countdown={null} />
        </div>
      ))}
      {home &&
        (kind === "week" ? WEEK_LINES : [null]).map((line, i) => (
          <div key={`parked-${i}`} className={`absolute top-0 left-0 ${LABEL_BOX}`}>
            <LabelLines track={home} parked kind={kind} podium={podium} countdown={line} />
          </div>
        ))}
    </div>
  );
});

/**
 * The season's tracks drawn as fine contour lines on the light page; a round night lens shows each race underneath,
 * in its winner's team colour, with the round, race, winner and team inside it. A mouse moves the lens over the
 * tracks (it tours when idle in the off-season); a phone's scroll moves the tracks under it. A click (a tap) on a
 * track puts its question in the ask box, without sending it: the ring flashes red once (`flash`), and while the
 * question waits there unasked (`cue`) the label's round line says Enter asks it and the lens waits on its track.
 * Every track is also a button for the keyboard and screen readers.
 *
 * The lens is one size for the window and the point of the year, keeps 24px of air round it, shows the map at night
 * through clear glass with every track in it lit, the one it's on brightest; its label fades while it travels and swaps
 * only while unseen. It opens first, as the map starts to draw (ENTRANCE.open, the craft pass, round 4, B1), growing
 * from its middle with its rim,
 * or at once where the reader points first, and says so through `onOpen` (once), so the ask box's radio chip can key
 * up as it lands; the off-season's tour waits till the engineer's line is in (`tourAt`). The line types in on the entrance's
 * clock (`line`, into the words' `[data-line-typed]` spans), and the races its driver won light as it goes (`wins`).
 *
 * The engineer points back: the races its open answer names are lit on the day map (`lit`), and a race name in the
 * answer sends the lens to its track (`hold`). The track the reader points at (the mouse resting on it, keyboard
 * focus, a tap, a race name in the answer) goes up through `onPoint`, so the ask box can offer its question; null once
 * the lens is let go.
 */
export function SeasonMap({
  tracks,
  state,
  parked,
  podium,
  wordsRef,
  onAsk,
  lit,
  litNow,
  waiting,
  hold,
  onPoint,
  onOpen,
  line,
  wins,
  cue,
  flash,
}: {
  tracks: MapTrack[];
  state: MapState;
  parked: number | null;
  podium: PodiumSlot[];
  wordsRef: React.RefObject<HTMLDivElement | null>;
  /** A click (or Enter on a track's button) asks for the track's question in the ask box. */
  onAsk: (question: string, track: number) => void;
  /** The tracks the open answer names, in the order it names them. */
  lit: number[];
  /** The answer is still coming: each race lights as it's named, without a stagger. */
  litNow: boolean;
  /** An answer is asked for and none of its words are in yet: the lens's rim pulses with the engineer's equalizer. */
  waiting: boolean;
  /** A race name in the answer pointed at (track) or let go (null); a new object each time. */
  hold: { track: number | null } | null;
  onPoint: (track: number | null) => void;
  /** The lens has opened for the first time. */
  onOpen: () => void;
  /** The engineer's line under the headline (its laptop copy: the off-season's tour waits for it). */
  line: string;
  /** The tracks its driver won, in round order: they light as it types. */
  wins: number[];
  /** The track whose question a click put in the ask box, while it waits there unasked (null: none). */
  cue: number | null;
  /** How many times a click has filled the ask box: each flashes the ring once. */
  flash: number;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const field = useRef<HTMLDivElement>(null);
  const night = useRef<SVGSVGElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const copies = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  // The track the label names
  const [shown, setShown] = useState<number | null>(parked);
  // The page's handlers change every render; the lens's listeners read the latest without being set up again
  const askRef = useRef(onAsk);
  const pointRef = useRef(onPoint);
  const holdRef = useRef(hold);
  const openRef = useRef(onOpen);
  // The engineer's line's length, for the lens's first opening: a new line alone doesn't set the lens up again
  const charsRef = useRef(line.length);
  const cueRef = useRef(cue);
  // The first race the open answer names: on a laptop the lens goes there and stays (null: none)
  const named = lit[0] ?? null;
  const namedRef = useRef(named);
  useEffect(() => {
    askRef.current = onAsk;
    pointRef.current = onPoint;
    holdRef.current = hold;
    openRef.current = onOpen;
    charsRef.current = line.length;
    cueRef.current = cue;
    namedRef.current = named;
  }, [onAsk, onPoint, hold, onOpen, line, cue, named]);
  // When the map first appeared: the entrance counts from here, so a new layout (a resize) doesn't start it again
  const born = useRef<number | null>(null);

  // Measure once the field is on screen, again whenever it or the words change size, and once the fonts are in (the
  // labels' size decides the lens's, and so the grid)
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    let boxes: Box[] | null = null;
    let alive = true;
    const range = document.createRange();
    const measure = () => {
      boxes ??= measureBoxes(tracks);
      const all = boxes;
      const rect = el.getBoundingClientRect();
      const phone = window.innerWidth < PHONE_MAX;
      const height = phone ? 0 : rect.height;
      const below: Obstacle[] = [];
      let labels: LabelSize[] = [];
      if (!phone) {
        // The map runs down to the words (his Dec 13 look), and the ask box beside or under them. From 1100px an open
        // answer takes the headline's place, so the headline's whole room is kept and the map never moves (his Dec 14
        // ask), and the room is the band's whole width: the headline and the box sit centred in it as one unit (the
        // craft pass, round 5), so where they sit, with a short headline or a long one, never moves the map. Under
        // 1100px the answer opens in the ask box, so the map runs down to the headline's capitals, as the lens does
        // (round 2: a one-line headline's spare line left a band over it)
        const words = wordsRef.current;
        const h1 = words?.querySelector("h1");
        let head: { left: number; right: number; top: number } | undefined;
        if (words && window.innerWidth >= ANSWER_IN_PLACE) {
          const b = words.getBoundingClientRect();
          const cs = getComputedStyle(words);
          head = { left: b.left + parseFloat(cs.paddingLeft), right: b.right - parseFloat(cs.paddingRight), top: b.top };
        } else if (h1) {
          range.selectNodeContents(h1);
          const b = range.getBoundingClientRect();
          if (b.width > 0) head = { left: b.left, right: b.right, top: b.top + capInset(h1) };
        }
        head ??= words?.firstElementChild?.getBoundingClientRect();
        const ask = document.getElementById(ASK_BOX_ID)?.getBoundingClientRect();
        for (const o of [head, ask]) {
          if (o && o.right > o.left) below.push({ left: o.left - rect.left, right: o.right - rect.left, top: o.top - rect.top });
        }
        labels = readLabels(copies.current, tracks.length, parked, range);
      }
      // Without the words measured, 150px is kept for them at the foot
      const bottom = phone || below.length ? 0 : 150;
      const key = sizeKey([rect.width, height, bottom, phone, below, labels]);
      setGeo((prev) =>
        prev && prev.key === key && prev.boxes === all
          ? prev
          : { width: rect.width, height, top: TOP, bottom, phone, boxes: all, below, labels, key },
      );
    };
    void document.fonts?.ready.then(() => {
      if (!alive) return;
      capInsets.clear();
      measure();
    });
    // The first measure at once; later ones once the size has rested, so a streaming answer growing the words
    // re-fits the map once, not on every token (each re-fit sends the lens home)
    let first = true;
    let timer = 0;
    const ro = new ResizeObserver(() => {
      if (first) {
        first = false;
        measure();
        return;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 200);
    });
    ro.observe(el);
    if (wordsRef.current) ro.observe(wordsRef.current);
    return () => {
      alive = false;
      ro.disconnect();
      window.clearTimeout(timer);
    };
    // The labels' copies change with the parked race, the point of the year and the podium
  }, [tracks, wordsRef, parked, state.kind, podium]);

  // The order the tracks are laid out in: round order, or on a phone the parked race first
  const order = useMemo(
    () => (geo?.phone ? phoneOrder(tracks.length, parked) : tracks.map((_, i) => i)),
    [geo?.phone, tracks, parked],
  );

  const layout: MapLayout | null = useMemo(() => {
    if (!geo || geo.width <= 0) return null;
    const boxes = order.map((i) => geo.boxes[i]);
    if (geo.phone) return phoneLayout(boxes, geo.width);
    const labels = geo.labels.length ? order.map((i) => geo.labels[i]) : [];
    return laptopLayout(boxes, geo.width, geo.height, geo.top, geo.bottom, { labels, below: geo.below });
  }, [geo, order]);

  const drawing: Drawing | null = useMemo(() => {
    if (!layout || !geo) return null;
    const scale = medianScale(layout.cells);
    return {
      width: geo.width,
      height: layout.height,
      rings: contourRings(scale),
      lw: (LINE * scale) / 0.3,
      magnify: magnifyOf(geo.phone),
      placed: layout.cells.map((c, k) => ({ c, t: tracks[order[k]], track: order[k], box: geo.boxes[order[k]] })),
      rank: outward(layout.cells, startCell(order, tracks, parked, geo.phone)),
    };
  }, [layout, geo, order, tracks, parked]);

  // The lens: positions are written straight to the DOM each frame, and only a change of track reaches React
  const lensState = useRef<{
    lens: Lens;
    // Coming on (the entrance reached it, or the reader got there first), and opened once (the chip keyed up)
    on: boolean;
    opened: boolean;
    locked: number | null;
    // The lock is the page's own (race week's or a finished race's track, set by the layout and by the idle wait), not
    // the reader's: on a laptop an open answer that names a race takes the lens from it, as it does from the tour
    parked: boolean;
    idleAt: number;
    tour: number;
    scrollAt: number;
    pointer: { x: number; y: number; at: number } | null;
    shown: number | null;
    // The live label's height and the words and size it was read for
    labelH: number;
    labelKey: string | null;
    // The track last sent up as pointed at, the answer's last hold acted on, and until when a phone's hold outlasts
    // the scroll it caused
    pointed: number | null;
    held: { track: number | null } | null;
    holdUntil: number;
    // The lens's one radius (from every label it may show), and the radius its ring and glass were last sized for
    R: number;
    sized: number;
    // How far the label has come on, the side of the centre it sits on, and the track lit under the lens
    labelA: number;
    flip: boolean;
    bright: number | null;
    // The next move lands at once, its label with it (the keyboard); the lens is fading out to jump (the tour's wrap)
    snap: boolean;
    snapLabel: boolean;
    jump: boolean;
    last: number;
  } | null>(null);

  // The engineer's line's length: its driver's wins light over its typing
  const chars = line.length;

  useEffect(() => {
    if (!layout || !field.current || !layout.cells.length) return;
    const cells = layout.cells;
    const reduce = prefersReducedMotion();
    const phone = geo?.phone ?? false;
    const magnify = magnifyOf(phone);
    const fieldWidth = geo?.width ?? 0;
    const R0 = layout.r;
    // On a laptop the lens holds each track and its label as one stack (the craft pass, round 2): it aims at the
    // stack's middle, and the label sits at the stack's end, never on the track. A phone's aims at the track
    const stacks = phone ? undefined : layout.stacks;
    const aim = cells.map((c, k) => ({ x: c.x, y: c.y + (stacks?.[k]?.dy ?? 0) }));
    // order[k] is the track at cell k; cellOf[track] is its cell
    const cellOf = new Map(order.map((t, k) => [t, k]));
    const home = parked != null ? (cellOf.get(parked) ?? 0) : null;
    // The lens starts on its race, the parked race, else the last race run (on a phone the first track, where the
    // scroll starts), and the entrance's drawing spreads out from it (startCell, outward)
    let lastRun = tracks.length - 1;
    while (lastRun > 0 && !tracks[lastRun].winner) lastRun--;
    const start = aim[startCell(order, tracks, parked, phone)];
    const prev = lensState.current;
    const now = performance.now();
    const st: NonNullable<typeof lensState.current> = {
      lens: prev?.lens ?? {
        x: start.x,
        y: start.y,
        vx: 0,
        vy: 0,
        tx: start.x,
        ty: start.y,
        ring: reduce ? 1 : 0,
        ap: reduce ? 1 : 0,
      },
      on: prev?.on ?? reduce,
      opened: prev?.opened ?? false,
      locked: home,
      parked: home != null,
      idleAt: now,
      tour: home ?? cellOf.get(lastRun) ?? cells.length - 1,
      scrollAt: 0,
      pointer: null,
      shown: prev?.shown ?? null,
      labelH: 0,
      labelKey: null,
      pointed: prev?.pointed ?? null,
      // Only a hold that comes after this layout counts (an old one would scroll a phone for nothing)
      held: holdRef.current,
      holdUntil: 0,
      // A laptop's radius comes with its layout; a phone's is grown to its labels below
      R: R0,
      sized: 0,
      labelA: prev?.labelA ?? 0,
      flip: prev?.flip ?? false,
      bright: null,
      snap: false,
      snapLabel: false,
      jump: false,
      last: performance.now(),
    };
    if (prev) {
      // A new layout (a resize): go home without gliding across the page
      const c = aim[st.locked ?? home ?? 0] ?? start;
      Object.assign(st.lens, { x: c.x, y: c.y, tx: c.x, ty: c.y, vx: 0, vy: 0 });
    }
    lensState.current = st;
    const el = field.current;
    // The keyboard's mark (its red rim) was the old lens's: the new one starts home, so the mark goes, unless a track's
    // button still has the focus, which takes the lens back to its track, rim and all (`keyOn` below; Claude review,
    // Dec 16: after a resize or a zoom the rim rode the lens home while the focus stayed on its track)
    const wasKeyed = el.dataset.keyed != null;
    delete el.dataset.keyed;
    const range = document.createRange();
    // A new drawing starts with no track lit under the lens
    night.current?.querySelectorAll("[data-bright]").forEach((g) => g.removeAttribute("data-bright"));

    /**
     * What sits under the map, in the field's px: the ask box, and the headline's capitals or, on a laptop with an
     * answer open, the answer's dark surface in its place (its whole box: the craft pass, round 3, S2).
     */
    const obstacles = (fr: DOMRect): Obstacle[] => {
      const out: Obstacle[] = [];
      const ask = document.getElementById(ASK_BOX_ID)?.getBoundingClientRect();
      if (ask && ask.width > 0) out.push({ left: ask.left - fr.left, right: ask.right - fr.left, top: ask.top - fr.top });
      const words = wordsRef.current;
      const surface = words?.querySelector("[data-answer-surface]")?.getBoundingClientRect();
      if (surface && surface.width > 0) {
        out.push({ left: surface.left - fr.left, right: surface.right - fr.left, top: surface.top - fr.top });
        return out;
      }
      const head = words?.querySelector("h1");
      if (head) {
        range.selectNodeContents(head);
        const b = range.getBoundingClientRect();
        if (b.width > 0) out.push({ left: b.left - fr.left, right: b.right - fr.left, top: b.top - fr.top + capInset(head) });
      }
      return out;
    };
    /**
     * A phone's sticky ask box at rest, in the field's px: the lens keeps its air from it, so on a short phone the first
     * screen's lens slides up off the first track a little rather than run under the box (the craft pass, round 3, S4:
     * 3px under it at 360x780). Raised by an answer, the box is left out: the label turns over the centre instead.
     */
    const restingAsk = (fr: DOMRect): Obstacle[] => {
      const box = document.getElementById(ASK_BOX_ID);
      if (!box || box.querySelector(":scope > [data-thread]")) return [];
      const b = box.getBoundingClientRect();
      return b.width > 0 ? [{ left: b.left - fr.left, right: b.right - fr.left, top: b.top - fr.top }] : [];
    };
    // One lens for this window and point of the year: big enough for every label it may show, inside the room the
    // map leaves it (between the top bar and the headline, with air). A laptop's came with its layout
    const sizeLens = () => {
      const box = copies.current;
      if (!box || stacks) return;
      const labels = Array.from(box.children, (v) => readLabel(v as HTMLElement, range));
      let room = fieldWidth;
      if (!phone) {
        const floor = Math.min(...obstacles(el.getBoundingClientRect()).map((o) => o.top));
        room = Math.min(room, Number.isFinite(floor) ? floor : layout.height);
      }
      st.R = lensRadius(labels, R0, room / 2 - RIM - AIR);
    };
    sizeLens();
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (!alive) return;
      capInsets.clear();
      sizeLens();
    });

    const show = (k: number | null) => {
      const t = k == null ? null : order[k];
      if (t !== st.shown) {
        st.shown = t;
        setShown(t);
      }
    };
    const goTo = (k: number) => {
      st.lens.tx = aim[k].x;
      st.lens.ty = aim[k].y;
    };
    // The track under the lens is the bright one; the rest sit back
    const setBright = (track: number) => {
      if (track === st.bright) return;
      const svg = night.current;
      if (st.bright != null) svg?.querySelector(`[data-night="${st.bright}"]`)?.removeAttribute("data-bright");
      svg?.querySelector(`[data-night="${track}"]`)?.setAttribute("data-bright", "");
      st.bright = track;
    };
    // The track the reader points at, sent up once per change
    const report = (track: number | null) => {
      if (track === st.pointed) return;
      st.pointed = track;
      pointRef.current(track);
    };
    // The lens comes on: the entrance reached it, or the reader got there first (the mouse over the tracks, a click, a
    // key, a race name in the answer, a phone's scroll). Not seen yet, it opens where it's sent rather than flying
    // there; the tour waits its whole idle from here
    // When the map first appeared: the entrance's clock
    const bornAt = (born.current ??= now);
    const comeOn = () => {
      if (st.on) return;
      st.on = true;
      st.snap = st.lens.ap <= 0.01;
      // The off-season's tour waits its idle from here, and never steps before the engineer's line is in (tourAt) and
      // the page's first picture has held (HERO_HOLD_MS)
      st.idleAt = Math.max(performance.now(), bornAt + tourAt(charsRef.current) + HERO_HOLD_MS - IDLE_MS);
    };
    // Hold the lens on a track (a click, keyboard focus, a race name in the answer). The keyboard's lands at once, its
    // label with it, the lens open: nothing trails the keys
    const holdOn = (k: number, snap = false) => {
      comeOn();
      // Whatever holds it now, the keyboard's mark goes (the focus's handler sets it again after its own hold)
      delete el.dataset.keyed;
      st.locked = k;
      st.parked = false;
      goTo(k);
      st.jump = false;
      if (snap) {
        st.snap = true;
        st.snapLabel = true;
        st.labelA = 0;
        st.lens.ring = 1;
        st.lens.ap = 1;
      }
      st.holdUntil = performance.now() + HOLD_MS;
    };
    // On a phone, bring a held track into the middle of the room above the ask box (smoothly, unless motion is
    // reduced); the hold lasts through that scroll
    const bringIntoView = (k: number) => {
      if (!phone || st.locked !== k) return;
      const head = Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0);
      const ask = document.getElementById(ASK_BOX_ID)?.getBoundingClientRect().top ?? window.innerHeight;
      const by = el.getBoundingClientRect().top + cells[k].y - (head + ask) / 2;
      if (Math.abs(by) < 8) return;
      st.holdUntil = performance.now() + HOLD_SCROLL_MS;
      window.scrollTo({ top: window.scrollY + by, behavior: reduce ? "instant" : "smooth" });
    };
    // Let go of a held track: the tour (off-season) or the parked race comes back
    const letGo = () => {
      st.locked = null;
      st.parked = false;
      delete el.dataset.keyed;
      st.idleAt = performance.now() - (state.kind === "off" ? 0 : IDLE_MS - 1000);
      report(null);
    };

    // On a phone the keyboard (or a tap) can hold the lens on a track; the reader's own scroll lets it go. The scroll
    // that focusing a hidden list button causes, or the one a hold starts, doesn't count
    const onScroll = () => {
      st.scrollAt = performance.now();
      if (phone) comeOn();
      if (phone && st.locked != null && st.scrollAt > st.holdUntil) letGo();
    };
    // A finger that drags (past a tap's wobble) or a turned wheel is the reader scrolling, however soon after a tap
    let touchY: number | null = null;
    // A drag or a wheel inside the ask box's answers scrolls them, not the page (they contain their own overscroll);
    // anywhere else on the box it's the page
    const inAsk = (e: Event) => e.target instanceof Element && !!e.target.closest(`#${ASK_BOX_ID} [role="log"]`);
    const onTouchStart = (e: TouchEvent) => {
      touchY = inAsk(e) ? null : (e.touches[0]?.clientY ?? null);
    };
    const onTouchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY;
      if (phone && st.locked != null && touchY != null && y != null && Math.abs(y - touchY) > 10) letGo();
    };
    const onWheel = (e: WheelEvent) => {
      if (phone && st.locked != null && !inAsk(e)) letGo();
    };
    const area = trackArea(cells, AREA_PAD);
    // The mouse leaving the tracks (or the map) lets go of a mouse-held track, so the tour (off-season) or the parked
    // race comes back
    const leave = () => {
      st.pointer = null;
      if (!phone) letGo();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || phone) return;
      const b = el.getBoundingClientRect();
      const x = e.clientX - b.left;
      const y = e.clientY - b.top;
      // The lens follows the mouse only over the tracks: below them (the headline, the ask box) or round them the
      // mouse is a plain pointer and the lens goes back (his Dec 13 look)
      if (x < area.left || x > area.right || y < area.top || y > area.bottom) {
        el.style.cursor = "";
        if (st.pointer) leave();
        return;
      }
      el.style.cursor = trackAt(cells, x, y, TRACK_PAD) != null ? "pointer" : "";
      comeOn();
      // A track the lens has settled on holds while the mouse is inside the lens, or within 1.6 cells' radii, and
      // still nearest its track (on a tablet the lens is wider than the gap, so a neighbour's centre sits inside it); a
      // neighbouring track takes over as soon as the mouse is nearer to it
      if (st.locked != null) {
        const c = cells[st.locked];
        const d = Math.hypot(x - c.x, y - c.y);
        if (d < Math.max(st.R + 8, R0 * 1.6) && nearestIndex(cells, x, y) === st.locked) return;
        st.locked = null;
        st.parked = false;
        delete el.dataset.keyed;
      }
      // The mouse takes over from the tour's jump: the lens comes back where it is and follows
      st.jump = false;
      st.lens.tx = x;
      st.lens.ty = y;
      st.pointer = { x, y, at: performance.now() };
      st.idleAt = performance.now() + (state.kind === "off" ? 6000 : 0);
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      el.style.cursor = "";
      leave();
    };
    const onClick = (e: MouseEvent) => {
      // The keyboard's list handles its own clicks (a key's click has no position)
      if ((e.target as HTMLElement).closest("[data-track-list]")) return;
      const b = el.getBoundingClientRect();
      // Only a track takes a click (a finger gets a little more room round it)
      const k = trackAt(cells, e.clientX - b.left, e.clientY - b.top, phone ? AREA_PAD : TRACK_PAD);
      if (k == null) return;
      holdOn(k);
      report(order[k]);
      // Its question goes in the ask box, focused but not sent (his Dec 13 look: no doors)
      askRef.current(trackQuestion(tracks[order[k]]), order[k]);
    };
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("touchstart", onTouchStart, { passive: true });
    addEventListener("touchmove", onTouchMove, { passive: true });
    addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("click", onClick);
    // The keyboard's track: the lens holds it at once, and its red rim shows while this mark and the focus both stay
    // (the guidelines review, round 4: after a mouse move or a scroll took the lens away, the rim marked a track
    // without the focus); on a phone it's scrolled into view, after the browser's own scroll to the focused button
    const keyOn = (t: number) => {
      const k = cellOf.get(t);
      if (k == null) return;
      holdOn(k, true);
      el.dataset.keyed = "";
      report(t);
      requestAnimationFrame(() => bringIntoView(k));
    };
    // The keyboard's list moves the lens through a custom event (its buttons are outside this effect)
    const onFocusTrack = (e: Event) => keyOn((e as CustomEvent<number>).detail);
    el.addEventListener("map-focus", onFocusTrack);
    // Focus leaving the list (Tab past either end, a click elsewhere, or Enter handing its question to the field) lets
    // go of its track on a laptop, as the mouse leaving the tracks does: the tour or the parked race comes back, and
    // the box stops offering that track's question (Claude review, Dec 16). A question waiting in the field still
    // keeps the lens on its track (`cue`). A phone's hold lasts till the reader scrolls, as a tap's does
    const onFocusOut = (e: FocusEvent) => {
      const list = e.target instanceof Element ? e.target.closest("[data-track-list]") : null;
      if (!list || phone) return;
      if (e.relatedTarget instanceof Node && list.contains(e.relatedTarget)) return;
      letGo();
    };
    el.addEventListener("focusout", onFocusOut);
    // A new layout while the lens held the keyboard's track, the focus still on it: the lens holds it again (the
    // list's buttons are in track order)
    if (wasKeyed) {
      const focused = document.activeElement;
      const t = focused ? [...el.querySelectorAll("[data-track-list] button")].indexOf(focused) : -1;
      if (t >= 0) keyOn(t);
    }

    // The entrance opens the lens first, as the map starts to draw (ENTRANCE.open)
    const lensOn = st.on ? null : window.setTimeout(comeOn, Math.max(0, bornAt + ENTRANCE.open - now));
    let raf = 0;
    const frame = (t: number) => {
      const dtMs = Math.min(64, Math.max(0, t - st.last));
      st.last = t;
      const lens = st.lens;
      // A race name in the answer pointed at (its track held, as a keyboard focus is) or let go
      const h = holdRef.current;
      if (h !== st.held) {
        st.held = h;
        const k = h?.track == null ? undefined : cellOf.get(h.track);
        if (k != null) {
          st.pointer = null;
          holdOn(k);
          bringIntoView(k);
          report(order[k]);
        } else if (h) {
          letGo();
        }
      }
      // On a laptop the page's own lock on the parked race gives way to an open answer that names a race, so the lens
      // goes to the first race it names in race week and after a race too (Claude review, Dec 17: the lock kept it on
      // the parked race beside an answer about another). The reader's mouse still comes first, and the idle wait parks
      // it again once the answer goes
      if (!phone && st.parked && st.locked != null && !st.pointer && namedRef.current != null && cellOf.has(namedRef.current)) {
        st.locked = null;
        st.parked = false;
      }
      if (phone && st.locked != null) {
        // Held by the keyboard, a tap or the answer: the lens stays on that track until the reader scrolls
      } else if (phone) {
        const top = el.getBoundingClientRect().top + window.scrollY;
        const at = scrollLens(cells, {
          fieldTop: top,
          scrollY: window.scrollY,
          maxScroll: document.documentElement.scrollHeight - window.innerHeight,
          viewport: window.innerHeight,
          resting: t - st.scrollAt > REST_MS,
        });
        lens.tx = at.x;
        lens.ty = at.y;
      } else if (st.locked == null) {
        const answered = namedRef.current == null ? undefined : cellOf.get(namedRef.current);
        // A mouse resting over the tracks settles the lens on the nearest one
        if (st.pointer && t - st.pointer.at > REST_MS) {
          const k = nearestIndex(cells, st.pointer.x, st.pointer.y);
          st.locked = k;
          st.parked = false;
          goTo(k);
          report(order[k]);
        } else if (!st.pointer && cueRef.current != null) {
          // A click's question waiting unasked in the ask box keeps the lens on its track, so its label says Enter
          // asks it: back there if the mouse dragged the lens off on its way to the box, and never toured or sent
          // home. The idle wait starts again once the question goes
          st.idleAt = t;
          const k = cellOf.get(cueRef.current);
          if (k != null) goTo(k);
        } else if (!st.pointer && answered != null) {
          // An open answer that names races holds the lens on the first it names, so the lens, the words and the lit
          // tracks tell one story (critic 5's #3: the lens labelled the race the tour had stopped on, beside an answer
          // about another). The reader's mouse, a race name pointed at and a click's question still come first, and
          // the field's offer stays the reader's (no report). The idle wait starts again once the answer goes
          st.idleAt = t;
          goTo(answered);
        } else if (!st.pointer && t - st.idleAt > IDLE_MS) {
          st.idleAt = t;
          if (state.kind === "off") {
            // The tour waits while an answer is open: nothing moves on the map while it's being read
            if (!reduce && !document.querySelector("[data-answer]")) {
              const next = (st.tour + 1) % cells.length;
              // From the last round back to the first it jumps (out, across, in) rather than flying over the map
              if (next < st.tour) st.jump = true;
              st.tour = next;
              goTo(next);
            }
          } else if (home != null) {
            st.locked = home;
            st.parked = true;
            goTo(home);
          }
        }
      }
      // Closed for the jump: it lands at once and opens there. The rim rides the iris, so the iris shut is the lens
      // gone; the ring's lead starts again for the opening
      if (st.jump && lens.ap <= 0.01) {
        st.jump = false;
        st.snap = true;
        lens.ring = 0;
      }
      if (!st.jump) {
        if (reduce || st.snap) {
          Object.assign(lens, { x: lens.tx, y: lens.ty, vx: 0, vy: 0 });
          st.snap = false;
        } else {
          const w = phone ? SPRING_PHONE : SPRING;
          [lens.x, lens.vx] = springStep(lens.x, lens.vx, lens.tx, w, dtMs / 1000);
          [lens.y, lens.vy] = springStep(lens.y, lens.vy, lens.ty, w, dtMs / 1000);
        }
      }
      const speed = Math.hypot(lens.vx, lens.vy);
      // It comes on as an iris, its ring first and then the night opening inside it, and closes the other way round
      // for the jump
      if (reduce) {
        lens.ring = 1;
        lens.ap = 1;
      } else if (st.on && !st.jump) {
        lens.ring = approach(lens.ring, 1, dtMs, RING_IN);
        if (lens.ring > IRIS_AFTER) lens.ap = approach(lens.ap, 1, dtMs, IRIS_IN);
      } else if (!st.jump || st.labelA <= 0.02) {
        // For the jump the label goes first, and the iris shuts once it's out (LABEL_OPEN)
        lens.ap = approach(lens.ap, 0, dtMs, IRIS_OUT);
        if (lens.ap < RING_AFTER) lens.ring = approach(lens.ring, 0, dtMs, RING_OUT);
      }
      // Open for the first time: the ask box's radio chip keys up
      if (!st.opened && lens.ap >= 0.99) {
        st.opened = true;
        openRef.current();
      }
      // The track the lens is on: the one whose stack it's nearest the middle of
      const n = nearestIndex(aim, lens.x, lens.y);
      setBright(order[n]);

      const R = st.R;
      // Drawn clear of the edges and the words, with air. A phone's only ever slides up, off its track, to keep clear of
      // the resting ask box (never down off the column's top); its label turns over the centre only to clear a raised
      // box (below). A laptop's is laid out so it isn't pushed off its track
      const fr = el.getBoundingClientRect();
      const spot = phone
        ? lensPlace(lens, R + RIM + AIR, R, fieldWidth, restingAsk(fr))
        : lensPlace(lens, R + RIM + AIR, R, fieldWidth, obstacles(fr), R + RIM + LENS.side);
      const lx = spot.x;
      const ly = phone ? Math.min(lens.y, spot.y) : spot.y;
      // Nothing is drawn until the lens has a size and a place (a measure before the page settles could give none)
      if (!(Number.isFinite(R) && R > 0 && Number.isFinite(lx) && Number.isFinite(ly))) {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (st.sized !== R) {
        st.sized = R;
        if (glass.current) glass.current.style.width = glass.current.style.height = `${2 * R}px`;
        if (ring.current) {
          ring.current.style.width = ring.current.style.height = `${2 * (R + RIM)}px`;
          // The rim's chalk band starts where the night ends, so no light page shows between them
          ring.current.style.setProperty("--lens-r", `${R}px`);
        }
      }
      // How far the night is open: the iris's radius
      const r = R;
      const open = r * lens.ap;

      // The label: the track under the lens, faded out while the lens travels and swapped only while unseen, so it
      // never flickers through the tracks on the way or names one the lens hasn't reached
      const lab = label.current;
      const key = lab ? `${lab.textContent}|${lab.offsetWidth}|${lab.offsetHeight}` : null;
      if (lab && key !== st.labelKey) {
        st.labelKey = key;
        st.labelH = lab.offsetHeight;
      }
      // A laptop's label has its own side of the track (its stack); only a phone's turns over the centre
      let flip = phone && spot.flip;
      if (phone) {
        // A phone's sticky ask box (raised by an answer) turns the label over the centre when it would reach it
        const ask = document.getElementById(ASK_BOX_ID)?.getBoundingClientRect();
        const half = (lab?.offsetWidth ?? 0) / 2;
        const cx = fr.left + lx;
        const limit = ask && ask.width > 0 && ask.left < cx + half && ask.right > cx - half ? ask.top - fr.top - 8 : Infinity;
        flip = labelTop(ly, r, st.labelH, limit) < ly;
      }
      const want = order[n];
      if ((st.shown !== want || st.flip !== flip) && st.labelA <= 0.02) {
        st.flip = flip;
        show(n);
      }
      const ready = !!lab && lab.dataset.track === String(st.shown) && st.shown === want && st.flip === flip;
      if (ready && st.snapLabel) {
        st.labelA = 1;
        st.snapLabel = false;
      } else {
        const target = ready && !st.jump && lens.ap > LABEL_OPEN && (reduce || speed < LABEL_SLOW) ? 1 : 0;
        st.labelA = approach(st.labelA, target, dtMs, target > st.labelA ? LABEL_IN : LABEL_OUT);
      }

      if (night.current) {
        const ns = night.current.style;
        // Magnified about the lens's centre: the clip, drawn before the magnifier, is the lens's radius over it
        ns.transformOrigin = `${lx.toFixed(1)}px ${ly.toFixed(1)}px`;
        ns.clipPath = `circle(${(open / magnify).toFixed(1)}px at ${lx.toFixed(1)}px ${ly.toFixed(1)}px)`;
        ns.opacity = lens.ap > 0 ? "1" : "0";
      }
      if (glass.current) {
        // The glass opens with the night (a clip, so its light and rim stay where they'll be, not shrunk)
        const gs = glass.current.style;
        gs.transform = `translate(${(lx - R).toFixed(1)}px, ${(ly - R).toFixed(1)}px)`;
        gs.clipPath = `circle(${open.toFixed(1)}px at 50% 50%)`;
        gs.opacity = lens.ap > 0 ? "1" : "0";
      }
      if (ring.current) {
        // The rim rides the night's edge as it opens and closes, so the iris is one dark disc growing from its middle:
        // no rim round the light page while the night catches up (the craft pass, round 4, B1: it read as a plate)
        const rs = ring.current.style;
        rs.transform = `translate(${(lx - R - RIM).toFixed(1)}px, ${(ly - R - RIM).toFixed(1)}px) scale(${((open + RIM) / (R + RIM)).toFixed(4)})`;
        rs.opacity = (0.9 * Math.min(1, 4 * lens.ap)).toFixed(3);
      }
      if (lab) {
        // A laptop's label sits at its stack's end, under its track or over it, its race's name scaled to fit; a
        // phone's just under the centre, or over it
        const k = st.shown == null ? undefined : cellOf.get(st.shown);
        const stack = k == null ? undefined : stacks?.[k];
        const top = stack ? ly + stack.top : labelTop(ly, r, st.labelH, Infinity, st.flip);
        const ls = lab.style;
        ls.setProperty("--fit", String(stack?.fit ?? 1));
        ls.transform = `translate(${lx.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, 0)`;
        // Clipped to the open night, in the label's own coordinates, so its plate never smudges the light page; the
        // plate's light lines up with the glass's from the lens's radius and centre
        ls.clipPath = `circle(${open.toFixed(1)}px at 50% ${(ly - top).toFixed(1)}px)`;
        ls.setProperty("--lens-r", `${R.toFixed(1)}px`);
        ls.setProperty("--lens-cy", `${(ly - top).toFixed(1)}px`);
        ls.opacity = st.labelA.toFixed(3);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      if (lensOn != null) window.clearTimeout(lensOn);
      removeEventListener("scroll", onScroll);
      removeEventListener("touchstart", onTouchStart);
      removeEventListener("touchmove", onTouchMove);
      removeEventListener("wheel", onWheel);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("click", onClick);
      el.removeEventListener("map-focus", onFocusTrack);
      el.removeEventListener("focusout", onFocusOut);
    };
  }, [layout, order, parked, tracks, podium, geo?.phone, geo?.width, state.kind, wordsRef]);

  // The engineer's line types in on the entrance's clock, and its driver's wins light as it goes: by elapsed time, so a
  // tab that was away catches up. Under reduced motion CSS shows both whole, and it writes them whole at once too, so
  // turning motion back on mid-visit shows them whole. It writes only the typed spans' text, which React leaves empty,
  // so a render never wipes it
  useEffect(() => {
    if (!layout) return;
    const at = (born.current ??= performance.now());
    const reduce = prefersReducedMotion();
    const typed = [...(wordsRef.current?.querySelectorAll<HTMLElement>("[data-line-typed]") ?? [])];
    const lights = [...(field.current?.querySelectorAll<SVGGElement>("[data-win]") ?? [])];
    let raf = 0;
    const frame = (t: number) => {
      const since = reduce ? Infinity : t - at;
      let more = false;
      for (const span of typed) {
        const text = span.dataset.text ?? "";
        // A line set in parts (its key's name in colour) types as one: each part from where it starts
        const from = Number(span.dataset.from ?? 0);
        const n = Math.max(0, typedAt(since, from + text.length) - from);
        // From its first character the copy is typing: its chip keys up
        if (!from) span.parentElement?.toggleAttribute("data-typing", n > 0);
        const [shown, rest] = span.children;
        // The rest stays in, unseen, so the typed part wraps as the whole line does
        if (shown && rest && shown.textContent !== text.slice(0, n)) {
          shown.textContent = text.slice(0, n);
          rest.textContent = text.slice(n);
        }
        if (n < text.length) more = true;
      }
      for (const g of lights) {
        if (g.hasAttribute("data-win-on")) continue;
        if (since >= Number(g.dataset.at)) g.setAttribute("data-win-on", "");
        else more = true;
      }
      if (more) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [layout, wins, line, wordsRef]);

  const focusTrack = (track: number) => {
    field.current?.dispatchEvent(new CustomEvent("map-focus", { detail: track }));
  };

  // Each track's cell, for its button in the keyboard's list: a focused button sits on its track, so the browser's
  // own scroll to it on a phone goes to the track, not to the top of the column
  const cellOfTrack = new Map(order.map((t, k) => [t, layout?.cells[k]]));
  const shownTrack = shown == null ? null : tracks[shown];
  const isParked = shown != null && shown === parked;
  const height = geo?.phone ? layout?.height : undefined;

  return (
    <div
      ref={field}
      data-map-field=""
      // The browser's own pans and zooms all work (the map reads no drags: a zoomed-in reader pans sideways too); a
      // tap's feedback is the lens, so no grey flash. A group, so the lens can show the keyboard's focus on a track
      className="group/map relative touch-manipulation overflow-hidden [-webkit-tap-highlight-color:transparent] min-[760px]:absolute min-[760px]:inset-0 min-[760px]:bottom-[var(--answer-grow,0px)] min-[1100px]:bottom-0"
      style={height ? { height } : undefined}
    >
      {drawing && (
        <>
          <DayMap
            drawing={drawing}
            uid={uid}
            parked={parked}
            kind={state.kind}
            lit={lit}
            litNow={litNow}
            wins={wins}
            chars={chars}
          />
          <NightMap drawing={drawing} uid={uid} parked={parked} kind={state.kind} svgRef={night} />
          {/* The lens's glass: a floodlit middle, a darker rim, a shadow inside its top edge. It, the ring, the label and
              the night map take no CSS transitions: the loop writes them every frame, and reduced motion's global
              0.01ms transition (globals.css) made one per write, so a frame could show the label faded in but not yet
              moved, in the map's corner (the craft pass, round 3) */}
          <div
            ref={glass}
            data-lens-glass=""
            aria-hidden="true"
            className="map-lens-glass pointer-events-none absolute top-0 left-0 rounded-full opacity-0 transition-none"
          />
          <div
            ref={ring}
            data-lens-ring=""
            aria-hidden="true"
            // The cut's edge: a 1.5px white rim on the night's edge (--lens-r, from the loop; hard steps, starting half a
            // pixel inside the night so no seam shows), the map running right up to it, and no shadow on the page, so the
            // lens reads as a window cut into the map, not a disc laid on it (the craft pass, round 3, L3). Its border
            // keeps the ring's size, unseen
            className="pointer-events-none absolute top-0 left-0 rounded-full border-[1.5px] border-transparent transition-none bg-[radial-gradient(circle_closest-side,transparent_calc(var(--lens-r,999px)-0.5px),var(--color-white)_calc(var(--lens-r,999px)-0.5px),var(--color-white)_calc(var(--lens-r,999px)+1.5px),transparent_calc(var(--lens-r,999px)+1.5px))] opacity-0"
          >
            {flash > 0 && (
              // A click on a track: the rim flashes red once (keyed, so each click plays it again; none under reduced
              // motion). Inset 2px from the ring's padding box (the night's edge plus 3.5px), so it lies on the rim
              <span
                key={flash}
                data-ring-flash=""
                className="absolute inset-[2px] animate-ring-flash rounded-full border-[1.5px] border-pw-red motion-reduce:hidden"
              />
            )}
            {/* The keyboard's focus on a track (its button is unseen, the lens is its ring): the click's red rim held,
                2px, while the focus stays and the lens is on its track (`data-keyed`; the craft pass, round 4, critic
                3's B6: focus looked like hover and the tour) */}
            <span
              data-ring-focus=""
              className="absolute inset-[2px] hidden rounded-full border-2 border-pw-red group-data-[keyed]/map:group-has-[[data-track-list]_button:focus-visible]/map:block"
            />
            {waiting && (
              // While the engineer thinks, the rim pulses red with its equalizer till the first words come (critic 3's
              // B5); under reduced motion it holds, steady
              <span
                data-ring-wait=""
                className="absolute inset-[2px] animate-ring-wait rounded-full border-[1.5px] border-pw-red motion-reduce:animate-none"
              />
            )}
          </div>
          <div
            ref={label}
            data-lens-label=""
            // The shell's dark colours inside, as in the ask box (globals.css), so the cue's red glyph is the night's
            // red text (#FF5C6C); the light page's is too dark on the night
            data-dark=""
            data-track={shown ?? undefined}
            className={`pointer-events-none absolute top-0 left-0 isolate opacity-0 transition-none ${LABEL_BOX} [text-shadow:0_0_2px_var(--color-map-night),0_0_4px_var(--color-map-night),0_0_8px_var(--color-map-night),0_0_14px_var(--color-map-night)]`}
          >
            {shownTrack && (
              <>
                {/* A soft plate under the words at every size, so no line of the map runs behind them (critic 4's L1 and
                    L2: on a laptop the neighbours' faded lines showed through the letters, and a phone's hard pad cut its
                    track like a sticker; round 2's laptop pad read as a tooltip). The night with the glass's own light
                    lined up over it (map-lens-plate), so only the lines go, not the light. Solid under the text, it fades
                    out across the label's side padding and 6px past its top and foot, so on a laptop it ends inside the
                    8px between the label and its track. On a phone, where the label sits on its own lit track, it
                    reaches 16px past the label all round and fades over that, so the neon fades out towards the words
                    instead of stopping on a straight edge (critic 5's #9); clipped to the lens with the label */}
                <div
                  aria-hidden="true"
                  data-label-plate=""
                  className="map-lens-plate absolute inset-x-0 top-[calc(-1*var(--plate-y))] bottom-[calc(-1*var(--plate-y))] -z-10 [--plate-y:6px] [mask-composite:intersect] [mask-image:linear-gradient(to_right,transparent,black_8px,black_calc(100%-8px),transparent),linear-gradient(to_bottom,transparent,black_6px,black_calc(100%-6px),transparent)] max-[760px]:-inset-x-4 max-[760px]:[--plate-y:16px] max-[760px]:[mask-image:linear-gradient(to_right,transparent,black_20px,black_calc(100%-20px),transparent),linear-gradient(to_bottom,transparent,black_16px,black_calc(100%-16px),transparent)]"
                />
                <LabelLines
                  track={shownTrack}
                  parked={isParked}
                  kind={state.kind}
                  podium={podium}
                  countdown={
                    state.kind === "week" ? (
                      <CountdownLine raceStart={state.raceStart} phase={state.phase} stale={state.stale} />
                    ) : null
                  }
                  cue={cue != null && shown === cue}
                />
              </>
            )}
          </div>
        </>
      )}
      {/* Measured before the map is laid out: the labels' size decides the lens's, and so the grid */}
      <LabelCopies tracks={tracks} parked={parked} kind={state.kind} podium={podium} boxRef={copies} />
      {/* The keyboard's and screen readers' way through the map: each track a button that moves the lens to it; Enter
          puts its question in the ask box */}
      <ol
        data-track-list=""
        aria-label={`The ${tracks[0]?.season ?? ""} season's races`}
        className="pointer-events-none absolute inset-0 m-0 list-none p-0"
      >
        {tracks.map((t, i) => {
          const c = cellOfTrack.get(i);
          return (
            <li key={t.round}>
              <button
                type="button"
                // Unseen without a clip (a clip would hide a control's focus ring; this one's ring is the lens)
                className="absolute top-0 left-0 size-px overflow-hidden whitespace-nowrap opacity-0"
                style={c ? { left: c.x, top: c.y } : undefined}
                onFocus={() => focusTrack(i)}
                onClick={() => {
                  focusTrack(i);
                  onAsk(trackQuestion(t), i);
                }}
              >
                {`Round ${t.round}, ${t.race}: ${t.winner ? `won by ${t.winner.surname}, ${t.winner.team}` : "not run yet"}`}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
