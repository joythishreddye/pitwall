"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { ASK_BOX_ID, countdownBoxes, gridWords } from "@/lib/home";
import type { Briefing, PodiumPicture } from "@/lib/schemas/briefing";
import { getTeamHexColor } from "@/lib/constants/teams";
import {
  type BarWords,
  type Box,
  type Cell,
  type LabelBox,
  type MapRoom,
  type MapState,
  type MapTrack,
  type ScrollRoom,
  LAPTOP_MIN,
  besideWindow,
  dayLabel,
  drawDelay,
  labelTop,
  laptopLayout,
  lensCeiling,
  lensColor,
  lensMargin,
  lineWeights,
  medianScale,
  nearestIndex,
  onTracks,
  phoneLayout,
  phoneOrder,
  roundLine,
  scrollFor,
  scrollLens,
  shortRace,
  startIndex,
  trackLine,
  trackQuestion,
  wonColor,
} from "@/lib/season-map";

/*
 * The season's tracks on the light page and the round night lens over them (DESIGN.md, The homepage), ported from the
 * Dec 13 mockup: the same grid, draw, lens and timings. The lens lives in a ref and its own frame loop, so moving it
 * never renders React; the two drawings render only when the layout or the season changes.
 */

/** The lens opens this long after the map appears, while the outlines still draw. */
const OPEN_MS = 1500;
/** The mouse still for this long: the lens moves on to the next track, or back to the race it parks on. */
const IDLE_MS = 3500;
/** After the mouse has moved over the map with no race to park on, the lens waits this much longer. */
const MOVED_MS = 6000;
/** The mouse gone into the ask box or off the page in race week or after a race: the lens starts home this much sooner. */
const LEFT_MS = 2500;
/** A phone's scroll still for this long: the lens settles on the nearest track. */
const REST_MS = 300;
/** How much of the way to its place the lens moves in one frame, and how much of the way to its size it grows. */
const FOLLOW = 0.14;
const FOLLOW_PHONE = 0.3;
const GROW = 0.08;
/** How far outside the lens its ring's outer edge is. */
const RING = 5;
/** The label's room to the window's edge: it stops there, so a long name over an outer track isn't cut off. */
const LABEL_EDGE = 8;
/** A race's name wider than this many of the lens's radii, or than this many px, takes two lines ("Bahrain GP in Malaysia"). */
const NAME_ROOM = 1.75;
const NAME_MAX = 180;

/** What the map is laid out against: the field, and on a laptop what the top bar and the words leave of it. */
interface Geometry extends MapRoom, BarWords {
  phone: boolean;
}

/** The map as drawn: `order[i]` is the track in cell i (a phone's column puts the parked race first). */
interface Drawing {
  geo: Geometry;
  height: number;
  r: number;
  /** The highest track's middle: on a laptop the lens goes no higher, however far up the mouse is. */
  highest: number;
  order: number[];
  cells: Cell[];
  boxes: Box[];
  contours: number[];
  line: number;
}

interface Lens {
  x: number;
  y: number;
  /** Where it's going. */
  tx: number;
  ty: number;
  r: number;
  /** The track it names. */
  track: number | null;
  /**
   * It stays on a track: "picked" by a click, until the page lets go of it (`picked`), or for the "mouse", until that
   * next moves over the map (the track that has the keyboard's focus).
   */
  held: "picked" | "mouse" | null;
  /** The tour's place in the season. */
  tour: number | null;
  openAt: number | null;
  idleAt: number;
  scrolledAt: number;
  /** The layout and the point of the year it last took its place in. */
  geo: Geometry | null;
  kind: MapState["kind"] | null;
}

const SVG = "http://www.w3.org/2000/svg";
const measured = new Map<string, Box>();

/** Each outline's own box, so a track is centred and sized by its real shape, not by its drawing's square frame. */
function measureBoxes(tracks: MapTrack[]): Box[] {
  const missing = tracks.filter((t) => !measured.has(t.d));
  if (missing.length) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.cssText = "position:absolute;visibility:hidden";
    document.body.append(svg);
    for (const t of missing) {
      const outline = document.createElementNS(SVG, "path");
      outline.setAttribute("d", t.d);
      svg.append(outline);
      const b = outline.getBBox();
      measured.set(t.d, { cx: b.x + b.width / 2, cy: b.y + b.height / 2, w: b.width, h: b.height });
    }
    svg.remove();
  }
  return tracks.map((t) => ({ ...measured.get(t.d)!, turn: t.turn }));
}

/** A track's label as it's drawn: its height, and each line's letters. */
function labelBox(label: Element): LabelBox {
  const box = label.getBoundingClientRect();
  const letters = document.createRange();
  const lines = Array.from(label.querySelectorAll("span, b, em, li"), (line) => {
    letters.selectNodeContents(line);
    const { width, top, bottom } = letters.getBoundingClientRect();
    return { half: width / 2, top: top - box.top, bottom: bottom - box.top };
  });
  return { tall: box.height, lines };
}

/** Sends the lens after the mouse; it waits this much longer than usual before it moves on by itself. */
function follow(st: Lens, x: number, y: number, wait: number) {
  st.tx = x;
  st.ty = y;
  st.held = null;
  st.idleAt = performance.now() + wait;
}

const prefersStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Puts an outline in its cell. */
const place = (c: Cell, b: Box) =>
  `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${c.rot}) scale(${c.s.toFixed(4)}) translate(${(-b.cx).toFixed(1)} ${(-b.cy).toFixed(1)})`;

/** A stroke's width in its outline's own units, so it's `px` wide on screen whatever the outline's scale. */
const stroke = (c: Cell, px: number) => (c.s ? (px / c.s).toFixed(1) : "0");

/** The season by day: contour lines round every track in the page's grey, and each outline in ink, drawing itself in. */
const DayMap = memo(function DayMap({
  drawing,
  tracks,
  parked,
  kind,
}: {
  drawing: Drawing;
  tracks: MapTrack[];
  parked: number | null;
  kind: MapState["kind"];
}) {
  const { cells, boxes, order, contours, line } = drawing;
  const color = (track: number) => {
    if (track !== parked) return undefined;
    if (kind === "week") return "var(--color-pw-red)";
    const winner = tracks[track].winner;
    return kind === "after" && winner ? wonColor(winner.teamRef) : undefined;
  };
  return (
    <svg
      data-day-tracks=""
      aria-hidden="true"
      viewBox={`0 0 ${drawing.geo.width} ${drawing.height}`}
      className="absolute inset-0 block size-full"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Every track's widest line first, so neighbours' contours run into each other as a map's do */}
      {contours.map((w, ring) => (
        <g key={ring}>
          {cells.map((c, i) => (
            <g key={tracks[order[i]].round} transform={place(c, boxes[i])}>
              <path d={tracks[order[i]].d} className="stroke-map-line" strokeWidth={stroke(c, w + 0.9)} />
              <path d={tracks[order[i]].d} className="stroke-map-chalk" strokeWidth={stroke(c, w)} />
            </g>
          ))}
        </g>
      ))}
      {cells.map((c, i) => {
        const track = tracks[order[i]];
        return (
          <g key={track.round} transform={place(c, boxes[i])}>
            <path
              data-round={track.round}
              d={track.d}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset="1"
              strokeWidth={stroke(c, line)}
              className="animate-map-draw stroke-map-ink motion-reduce:animate-none motion-reduce:[stroke-dashoffset:0]"
              style={{ animationDelay: `${drawDelay(track.round)}ms`, stroke: color(order[i]) }}
            />
          </g>
        );
      })}
    </svg>
  );
});

/** The same map at night, each track lit in its winner's team colour. The lens is a hole onto it. */
const NightMap = memo(function NightMap({
  drawing,
  tracks,
  parked,
  kind,
  svgRef,
}: {
  drawing: Drawing;
  tracks: MapTrack[];
  parked: number | null;
  kind: MapState["kind"];
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const { cells, boxes, order, contours, line } = drawing;
  const color = (track: number) =>
    track === parked && kind === "week" ? "var(--color-pw-red)" : tracks[track].color;
  return (
    <svg
      ref={svgRef}
      data-night-tracks=""
      aria-hidden="true"
      viewBox={`0 0 ${drawing.geo.width} ${drawing.height}`}
      className="absolute inset-0 block size-full bg-map-night transition-none [clip-path:circle(0px_at_50%_50%)]"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {contours.map((w, ring) => (
        <g key={ring}>
          {cells.map((c, i) => (
            <g key={tracks[order[i]].round} transform={place(c, boxes[i])}>
              <path
                d={tracks[order[i]].d}
                stroke={color(order[i])}
                strokeOpacity={0.22}
                strokeWidth={stroke(c, w + 0.9)}
              />
              <path d={tracks[order[i]].d} className="stroke-map-night" strokeWidth={stroke(c, w)} />
            </g>
          ))}
        </g>
      ))}
      {cells.map((c, i) => {
        const track = tracks[order[i]];
        return (
          <g key={track.round} transform={place(c, boxes[i])}>
            <path d={track.d} stroke={color(order[i])} strokeOpacity={0.35} strokeWidth={stroke(c, line * 4.2)} />
            <path d={track.d} stroke={color(order[i])} strokeWidth={stroke(c, line * 1.7)} />
            <path d={track.d} stroke="#fff" strokeOpacity={0.8} strokeWidth={stroke(c, line * 0.45)} />
          </g>
        );
      })}
    </svg>
  );
});

/** The next race's line in the lens: the time left, then what the race is doing. */
function CountdownLine({ raceStart, phase, stale }: { raceStart: string; phase: Briefing["phase"]; stale: boolean }) {
  const [date, time] = raceStart.split("T");
  const left = useCountdown(date, time ?? null);
  // Past the briefing's validUntil with no fresh one, the race may have ended: the page stops saying it's on
  if (stale) return "Checking for the latest…";
  if (phase === "under_way") return "Race under way";
  if (phase === "results_soon") return "Result coming in";
  const [d, h, m, s] = countdownBoxes(left);
  return `Lights out in ${Number(d)}d ${h}:${m}:${s}`;
}

const LABEL_LINE = "block text-[15px] font-semibold not-italic tabular-nums";

/** What the lens says over one track. Every track's is ready in the page and the lens shows its own at once. */
const TrackLabel = memo(function TrackLabel({
  track,
  state,
  isParked,
  podium,
}: {
  track: MapTrack;
  state: MapState;
  isParked: boolean;
  podium: PodiumPicture["podium"];
}) {
  return (
    <div hidden>
      <span className="block text-[13px] font-medium text-map-night-text">{roundLine(track, isParked)}</span>
      <b className="mx-auto block w-fit max-w-(--name-room) font-display text-[24px] leading-[1.05] font-extrabold text-balance whitespace-normal">
        {shortRace(track.race)}
      </b>
      {isParked && state.kind === "week" && !track.winner ? (
        <em className={LABEL_LINE}>
          <CountdownLine raceStart={state.raceStart} phase={state.phase} stale={state.stale} />
        </em>
      ) : isParked && state.kind === "after" && podium.length ? (
        // A stronger shadow than the label's: the winner's name can lie on his own track, in the same colour
        <ol className="mt-1 text-[15px] leading-[1.3] font-semibold [text-shadow:0_0_2px_var(--color-map-night),0_0_4px_var(--color-map-night),0_0_6px_var(--color-map-night),0_0_10px_var(--color-map-night)]">
          {podium.map((slot) => (
            <li key={slot.position} style={{ color: lensColor(getTeamHexColor(slot.teamId)) }}>
              <i className="mr-1.5 text-map-night-text not-italic">{slot.position}</i>
              {slot.name.split(" ").slice(-1)[0] || slot.code}
            </li>
          ))}
        </ol>
      ) : (
        <em
          className={LABEL_LINE}
          style={{ color: track.winner ? lensColor(track.color) : "var(--color-map-night-text)" }}
        >
          {trackLine(track)}
        </em>
      )}
    </div>
  );
});

/** What the keyboard's list says for a track: the race and how it was won, or its day. */
function describe(track: MapTrack): string {
  const w = track.winner;
  const race = `Round ${track.round}, ${track.race}: `;
  if (!w) {
    const day = dayLabel(track.day);
    return race + (day ? `raced ${day}` : "not run yet");
  }
  const from = gridWords(w.grid);
  return race + `won by ${w.surname}` + (from ? ` from ${from}` : `, ${w.team}`);
}

/**
 * The map. The lens follows the mouse over the whole page and names the track it's on, or nothing past the tracks; with
 * the mouse still it tours the season, or goes back to the race it parks on (race week and after a race). On a phone the
 * tracks run in one column and the page's scroll moves them under it. A click on a track asks its question (`onAsk`;
 * `byKey` when it came from the keyboard's list) and keeps the lens there while the page has it up (`picked`).
 */
export const SeasonMap = memo(function SeasonMap({
  tracks,
  state,
  parked,
  podium,
  headRef,
  threadRef,
  picked,
  onAsk,
  onLetGo,
}: {
  tracks: MapTrack[];
  state: MapState;
  parked: number | null;
  podium: PodiumPicture["podium"];
  /** The headline's block: the laptop's grid ends over it. */
  headRef: React.RefObject<HTMLDivElement | null>;
  /** The open answer: on a phone it makes the page taller, which must not move the lens. */
  threadRef: React.RefObject<HTMLDivElement | null>;
  /** The page still has the clicked track's question or answer up: the lens stays on it, wherever the mouse goes. */
  picked: boolean;
  onAsk: (question: string, byKey: boolean) => void;
  /** A click past the tracks: the lens is the mouse's again. */
  onLetGo: () => void;
}) {
  const field = useRef<HTMLDivElement>(null);
  const night = useRef<SVGSVGElement>(null);
  const rim = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const lens = useRef<Lens>({
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
    r: 0,
    track: null,
    held: null,
    tour: null,
    openAt: null,
    idleAt: 0,
    scrolledAt: 0,
    geo: null,
    kind: null,
  });
  const [geo, setGeo] = useState<Geometry | null>(null);
  const kind = state.kind;

  useEffect(() => {
    const el = field.current;
    const head = headRef.current;
    if (!el || !head) return;
    const laptop = matchMedia(`(min-width: ${LAPTOP_MIN}px)`);
    const header = document.querySelector("header");
    const logo = header?.querySelector("a");
    const links = header?.querySelector("nav");
    const measure = () => {
      const box = el.getBoundingClientRect();
      const bar = header?.getBoundingClientRect().bottom ?? box.top;
      const [mark, nav] = [logo, links].map((part) => part?.getBoundingClientRect());
      const next: Geometry = laptop.matches
        ? {
            phone: false,
            width: box.width,
            height: box.height,
            top: Math.max(84, bar - box.top + 8),
            words: box.bottom - head.getBoundingClientRect().top,
            logo: (mark?.right ?? box.left) - box.left,
            links: (nav?.left ?? box.right) - box.left,
            foot: Math.max(mark?.bottom ?? box.top, nav?.bottom ?? box.top) - box.top,
          }
        : { phone: true, width: box.width, height: 0, top: 0, words: 0, logo: 0, links: 0, foot: 0 };
      setGeo((g) =>
        g && (Object.keys(next) as (keyof Geometry)[]).every((key) => g[key] === next[key]) ? g : next,
      );
    };
    // The headline's block too: a longer one, or its font arriving, changes the room the grid has over it. And the top
    // bar's words, which their font makes wider or narrower
    const watch = new ResizeObserver(measure);
    for (const part of [el, head, logo, links]) if (part) watch.observe(part);
    return () => watch.disconnect();
  }, [headRef]);

  const drawing = useMemo<Drawing | null>(() => {
    if (!geo || !geo.width || !tracks.length) return null;
    const order = geo.phone ? phoneOrder(tracks.length, parked) : tracks.map((_, i) => i);
    const boxes = measureBoxes(order.map((i) => tracks[i]));
    const { cells, r, height } = geo.phone ? phoneLayout(boxes, geo.width) : laptopLayout(boxes, geo);
    const highest = Math.min(...cells.map((c) => c.y));
    return { geo, height, r, highest, order, cells, boxes, ...lineWeights(medianScale(cells)) };
  }, [geo, tracks, parked]);

  const start = startIndex(tracks);

  useEffect(() => {
    const st = lens.current;
    if (picked || st.held !== "picked") return;
    // Its answer is closed, or something is asked: the lens waits there as it does for a still mouse, then moves on
    st.held = null;
    st.idleAt = performance.now();
  }, [picked]);

  useEffect(() => {
    const el = field.current;
    const dark = night.current;
    const ring = rim.current;
    const label = tag.current;
    if (!drawing || !el || !dark || !ring || !label) return;
    const { cells, order, r: R, highest } = drawing;
    const { phone, width } = drawing.geo;
    const still = prefersStill();
    const st = lens.current;
    const home = phone ? 0 : (parked ?? start);
    const aim = (i: number) => {
      st.tx = cells[i].x;
      st.ty = cells[i].y;
    };

    // It starts at home; a new layout keeps it on its track, and a new point of the year sends it home again
    if (st.geo !== drawing.geo) {
      const at = st.track == null ? -1 : order.indexOf(st.track);
      aim(at < 0 ? home : at);
      st.x = st.tx;
      st.y = st.ty;
      st.geo = drawing.geo;
    }
    if (st.kind !== kind) {
      aim(home);
      st.held = null;
      st.idleAt = performance.now();
      st.tour = start;
      st.kind = kind;
    }

    // Every label is measured once, all of them shown for it, so moving the lens measures nothing
    const labels = Array.from(label.children);
    label.style.setProperty("--name-room", `${Math.round(Math.min(NAME_MAX, R * NAME_ROOM))}px`);
    labels.forEach((row) => row.removeAttribute("hidden"));
    const boxes = labels.map(labelBox);
    labels.forEach((row) => row.setAttribute("hidden", ""));
    // By cell, as the lens looks its nearest track up
    const margins = order.map((track) => lensMargin(boxes[track], R, LABEL_EDGE));

    let named: number | null = null;
    const name = (track: number) => {
      named = track;
      st.track = track;
      labels.forEach((row, i) => row.toggleAttribute("hidden", i !== track));
      label.dataset.track = String(tracks[track].round);
    };
    // The one it shows can change its words (the countdown's end) or its font
    const watch = new ResizeObserver(() => {
      if (named == null) return;
      boxes[named] = labelBox(labels[named]);
      margins[order.indexOf(named)] = lensMargin(boxes[named], R, LABEL_EDGE);
    });
    watch.observe(label);

    const onScroll = () => {
      st.scrolledAt = performance.now();
    };
    addEventListener("scroll", onScroll, { passive: true });

    // The mouse anywhere on the page, so the lens never stops at the edge of the words and then has to catch up. In the
    // ask box, on the top bar's links and wordmark or off the page, it stays where it was
    let away = true;
    const leave = () => {
      if (away) return;
      away = true;
      st.idleAt = performance.now() - (parked == null ? 0 : LEFT_MS);
    };
    const onMove = (e: PointerEvent) => {
      if (phone || e.pointerType !== "mouse") return;
      if (e.target instanceof Element && e.target.closest(`#${ASK_BOX_ID}, header :is(a, nav)`)) return leave();
      away = false;
      const box = el.getBoundingClientRect();
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      el.style.cursor = onTracks(cells, x, y) ? "pointer" : "";
      if (st.held === "picked") return;
      follow(st, x, y, parked == null ? MOVED_MS : 0);
    };
    addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);

    let raf = 0;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (st.openAt == null) {
        st.openAt = t + (still ? 0 : OPEN_MS);
        st.idleAt = t;
      }
      if (phone) {
        const to = scrollLens(cells, {
          ...scrollRoom(el, threadRef.current),
          scrollY,
          resting: t - st.scrolledAt > REST_MS,
        });
        st.tx = to.x;
        st.ty = to.y;
      }
      const pace = still ? 1 : phone ? FOLLOW_PHONE : FOLLOW;
      // By the window's side it stops where the label of the track it's going to still fits inside it
      st.x += (besideWindow(cells, margins, { x: st.tx, y: st.ty }, width) - st.x) * pace;
      st.y += (st.ty - st.y) * pace;
      if (!phone) st.y = Math.max(st.y, highest);
      const near = order[nearestIndex(cells, st.x, st.y)];
      st.r += ((t >= st.openAt ? R : 0) - st.r) * (still ? 1 : GROW);

      // Never over the top bar's words: it's drawn under them, still on the track it's on
      const low = phone ? st.y : Math.max(st.y, lensCeiling(drawing.geo, st.x, Math.max(R, st.r) + RING));
      const x = st.x.toFixed(1);
      const y = low.toFixed(1);
      dark.style.clipPath = `circle(${st.r.toFixed(1)}px at ${x}px ${y}px)`;
      ring.style.width = ring.style.height = `${((st.r + RING) * 2).toFixed(1)}px`;
      ring.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      ring.style.opacity = st.r > 4 ? "0.9" : "0";
      ring.toggleAttribute("data-held", st.held === "picked");
      if (near !== named) name(near);
      const box = boxes[near];
      const aside = Math.max(0, ...box.lines.map((line) => line.half)) + LABEL_EDGE;
      const middle = Math.max(aside, Math.min(st.x, width - aside));
      // Its label stays with the track, clear of the next row
      const top = low + labelTop(box, st.r, Math.abs(middle - st.x), low - st.y);
      label.style.transform = `translate(${middle.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, 0)`;
      // Past the tracks the lens is empty
      label.style.opacity = st.r > R * 0.8 && onTracks(cells, st.x, st.y) ? "1" : "0";

      if (!phone && !st.held && t - st.idleAt > IDLE_MS) {
        st.idleAt = t;
        if (parked != null) {
          aim(home);
        } else if (!still) {
          st.tour = ((st.tour ?? start) + 1) % cells.length;
          aim(st.tour);
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      removeEventListener("scroll", onScroll);
      removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", leave);
      el.style.cursor = "";
    };
  }, [drawing, tracks, parked, start, kind, threadRef]);

  /**
   * Takes the lens to a track and keeps it there. On a phone the scroll moves the lens, so the page goes to where the
   * lens is over the track, clear of an open answer.
   */
  const goTo = (i: number, held: "picked" | "mouse") => {
    if (!drawing || !field.current) return;
    if (drawing.geo.phone) {
      scrollTo({
        top: scrollFor(drawing.cells, i, scrollRoom(field.current, threadRef.current)),
        behavior: prefersStill() ? "auto" : "smooth",
      });
      return;
    }
    const st = lens.current;
    st.tx = drawing.cells[i].x;
    st.ty = drawing.cells[i].y;
    st.held = held;
  };
  const question = (i: number) => trackQuestion(tracks[i], kind === "week" && i === parked);

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!drawing) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    // The track the lens names there: over the top row it's level with it
    const near = nearestIndex(drawing.cells, x, drawing.geo.phone ? y : Math.max(y, drawing.highest));
    if (!onTracks(drawing.cells, x, y)) {
      // Past the tracks: nothing to ask, and a picked track lets go
      const st = lens.current;
      if (st.held !== "picked") return;
      follow(st, x, y, parked == null ? MOVED_MS : 0);
      onLetGo();
      return;
    }
    goTo(near, "picked");
    onAsk(question(drawing.order[near]), false);
  };
  const onBlurTrack = () => {
    if (lens.current.held === "mouse") lens.current.held = null;
    lens.current.idleAt = performance.now();
  };

  return (
    <div
      ref={field}
      data-map-field=""
      className="group/map pointer-events-auto relative z-1 min-h-[46svh] flex-none touch-manipulation overflow-hidden [-webkit-tap-highlight-color:transparent] min-[760px]:absolute min-[760px]:inset-0 min-[760px]:min-h-0"
      style={drawing?.geo.phone ? { height: drawing.height } : undefined}
      onClick={onClick}
    >
      {drawing ? (
        <>
          <DayMap drawing={drawing} tracks={tracks} parked={parked} kind={kind} />
          <NightMap drawing={drawing} tracks={tracks} parked={parked} kind={kind} svgRef={night} />
          <div
            ref={rim}
            data-lens-ring=""
            aria-hidden="true"
            // Thicker while it stays on a clicked track, or on the one that has the keyboard's focus
            className="pointer-events-none absolute top-0 left-0 z-2 rounded-full border-[1.5px] border-map-ink opacity-0 transition-none data-held:border-[3px] group-has-[[data-track-list]_:focus-visible]/map:border-[3px]"
          />
          <div
            ref={tag}
            data-lens-label=""
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-2 text-center whitespace-nowrap text-white opacity-0 transition-none [text-shadow:0_0_3px_var(--color-map-night),0_0_8px_var(--color-map-night)]"
          >
            {tracks.map((track, i) => (
              <TrackLabel
                key={track.round}
                track={track}
                state={state}
                isParked={i === parked}
                podium={podium}
              />
            ))}
          </div>
          {/* The keyboard's and a screen reader's way round the map: a button on each track. The mouse never meets them */}
          <ol
            data-track-list=""
            aria-label={`The ${tracks[0].season} season's races`}
            className="pointer-events-none absolute inset-0 m-0 list-none p-0"
          >
            {drawing.order.map((track, i) => (
              <li key={tracks[track].round}>
                <button
                  type="button"
                  className="absolute size-px overflow-hidden whitespace-nowrap opacity-0"
                  style={{ left: drawing.cells[i].x, top: drawing.cells[i].y }}
                  onFocus={() => goTo(i, "mouse")}
                  onBlur={onBlurTrack}
                  onClick={(e) => {
                    // Not the field's click too: a key's has no place on the map
                    e.stopPropagation();
                    onAsk(question(track), true);
                    // The question took the focus off this track; the lens stays on it, as after a click
                    goTo(i, "picked");
                  }}
                >
                  {describe(tracks[track])}
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
});

/** What a phone's scroll is measured against now; the open answer's height doesn't count, so it never moves the lens. */
function scrollRoom(field: HTMLElement, thread: HTMLElement | null): ScrollRoom {
  return {
    fieldTop: field.getBoundingClientRect().top + scrollY,
    maxScroll: document.documentElement.scrollHeight - innerHeight - (thread?.offsetHeight ?? 0),
    viewport: innerHeight,
  };
}
