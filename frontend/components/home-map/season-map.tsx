"use client";

import { Fragment, memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { ASK_BOX_ID, countdownBoxes } from "@/lib/home";
import { formatRaceDate } from "@/lib/format";
import type { PodiumPicture } from "@/lib/schemas/briefing";
import {
  PHONE_MAX,
  labelRadius,
  labelTop,
  laptopLayout,
  medianScale,
  nearestIndex,
  phoneLayout,
  phoneOrder,
  scrollLens,
  shortRace,
  trackArea,
  trackAt,
  trackLine,
  trackQuestion,
  winnerTextColor,
  type Box,
  type Cell,
  type MapLayout,
  type MapState,
  type MapTrack,
} from "@/lib/season-map";

type PodiumSlot = PodiumPicture["podium"][number];

/** What the field measured: its size, the room the words leave and each outline's own box. */
interface Geometry {
  width: number;
  height: number;
  top: number;
  bottom: number;
  phone: boolean;
  boxes: Box[];
}

interface Lens {
  x: number;
  y: number;
  tx: number;
  ty: number;
  r: number;
  // How far it has come on: it fades in near its full size, like lights coming up, never grows from a point
  a: number;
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
  /** The contour rings' stroke widths and the line's, in screen px at the median scale. */
  ws: number[];
  lw: number;
  placed: Placed[];
}

// The rings around each outline, in screen px at the median scale (the mockup's contour lines), and the line itself
const RINGS = [44, 35, 26, 18, 10];
const LINE = 2.2;
// The mouse lens tours the map after this long idle in the off-season; in race week and after a race it goes home
const IDLE_MS = 3500;
// A resting mouse or scroll settles the lens on a track after this long
const REST_MS = 300;
// The map's top margin on a laptop
const TOP = 16;
// The lens follows the mouse only this far round the tracks; a track takes a click this far round its own outline
const AREA_PAD = 24;
const TRACK_PAD = 8;
// A hold on a phone (a tap, keyboard focus, a race name in the answer) outlasts the scroll it causes by this long;
// a smooth scroll to a far track gets longer
const HOLD_MS = 800;
const HOLD_SCROLL_MS = 1600;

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

/** The parked race's colour: red for the next race in race week, its winner's after it; none in the off-season. */
function parkedColor(kind: MapState["kind"], t: MapTrack): string | undefined {
  return kind === "week" ? "var(--color-pw-red)" : kind === "after" && t.winner ? t.color : undefined;
}

/** A track at night: its rings faint in its colour, the line in its colour with a soft glow and a white core. */
function NightTrack({ c, box, href, color, ws, lw }: { c: Cell; box: Box; href: string; color: string; ws: number[]; lw: number }) {
  return (
    <g transform={place(c, box)} fill="none" strokeLinejoin="round" strokeLinecap="round">
      {ws.map((w) => (
        <Fragment key={w}>
          <use href={href} stroke={color} strokeOpacity={0.22} strokeWidth={px(c, w + 0.9)} />
          <use href={href} style={{ stroke: "var(--color-map-night)" }} strokeWidth={px(c, w)} />
        </Fragment>
      ))}
      <use href={href} style={{ stroke: color }} strokeOpacity={0.35} strokeWidth={px(c, lw * 4.2)} />
      <use href={href} style={{ stroke: color }} strokeWidth={px(c, lw * 1.7)} />
      <use href={href} stroke="white" strokeOpacity={0.8} strokeWidth={px(c, lw * 0.45)} />
    </g>
  );
}

/**
 * The day map: every track's contour rings and ink line, drawing in once on arrival, and the races the open answer
 * names lit as at night (fading in 300ms in the order it names them, 80ms apart once the answer is whole; each as
 * it comes while it streams; out in 200ms). Drawn again only when the layout or the lit races change.
 */
const DayMap = memo(function DayMap({
  drawing,
  uid,
  parked,
  kind,
  lit,
  litNow,
}: {
  drawing: Drawing;
  uid: string;
  parked: number | null;
  kind: MapState["kind"];
  lit: number[];
  litNow: boolean;
}) {
  const { width, height, ws, lw, placed } = drawing;
  const rank = new Map(lit.map((t, i) => [t, i]));
  return (
    <svg aria-hidden="true" className="absolute inset-0 block h-full w-full" viewBox={`0 0 ${width} ${height}`}>
      <defs>
        {placed.map(({ t }) => (
          <path key={t.round} id={`${uid}-t${t.round}`} d={t.d} />
        ))}
      </defs>
      {ws.map((w) =>
        placed.map(({ c, t, box }) => (
          <g key={`${w}-${t.round}`} transform={place(c, box)} fill="none" strokeLinejoin="round">
            <use href={`#${uid}-t${t.round}`} style={{ stroke: "var(--color-map-line)" }} strokeWidth={px(c, w + 0.9)} />
            <use href={`#${uid}-t${t.round}`} style={{ stroke: "var(--color-map-chalk)" }} strokeWidth={px(c, w)} />
          </g>
        )),
      )}
      {placed.map(({ c, t, track, box }) => (
        <g key={t.round} transform={place(c, box)} fill="none" strokeLinejoin="round" strokeLinecap="round">
          <path
            d={t.d}
            pathLength={1}
            className="animate-map-draw [stroke-dasharray:1] [stroke-dashoffset:1] motion-reduce:animate-none motion-reduce:[stroke-dashoffset:0]"
            style={{ stroke: (track === parked && parkedColor(kind, t)) || "var(--color-map-ink)", animationDelay: `${t.round * 45}ms` }}
            strokeWidth={px(c, lw)}
          />
        </g>
      ))}
      {placed.map(({ c, t, track, box }) => {
        const n = rank.get(track);
        const href = `#${uid}-t${t.round}`;
        const color = (track === parked && parkedColor(kind, t)) || t.color;
        return (
          <g
            key={`lit-${t.round}`}
            data-lit={n != null ? "" : undefined}
            className="opacity-0 transition-opacity duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] data-lit:opacity-100 data-lit:duration-300 motion-safe:data-lit:delay-(--lit-delay)"
            style={{ "--lit-delay": `${litNow ? 0 : (n ?? 0) * 80}ms` } as React.CSSProperties}
          >
            {/* The track's own silhouette out to its widest ring, turned to night (picked by capture over a small
                lens round each: six circles on the page, and the lens stops being the one round thing) */}
            <use
              href={href}
              transform={place(c, box)}
              style={{ fill: "var(--color-map-night)", stroke: "var(--color-map-night)" }}
              strokeWidth={px(c, ws[0] + 0.9)}
              strokeLinejoin="round"
            />
            <NightTrack c={c} box={box} href={href} color={color} ws={ws.slice(1)} lw={lw} />
          </g>
        );
      })}
    </svg>
  );
});

/** The same map at night, shown only inside the lens (the lens's loop writes its clip and opacity). */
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
  const { width, height, ws, lw, placed } = drawing;
  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      className="absolute inset-0 block h-full w-full"
      style={{ clipPath: "circle(0px at 50% 50%)" }}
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
          ws={ws}
          lw={lw}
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

/**
 * The season's tracks drawn as fine contour lines on the light page; a round night lens shows each race underneath,
 * in its winner's team colour, with the round, race, winner and team inside it. A mouse moves the lens over the
 * tracks (it tours when idle in the off-season); a phone's scroll moves the tracks under it. A click (a tap) on a
 * track puts its question in the ask box, without sending it. Every track is also a button for the keyboard and
 * screen readers.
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
  hold,
  onPoint,
}: {
  tracks: MapTrack[];
  state: MapState;
  parked: number | null;
  podium: PodiumSlot[];
  wordsRef: React.RefObject<HTMLDivElement | null>;
  onAsk: (question: string) => void;
  /** The tracks the open answer names, in the order it names them. */
  lit: number[];
  /** The answer is still coming: each race lights as it's named, without a stagger. */
  litNow: boolean;
  /** A race name in the answer pointed at (track) or let go (null); a new object each time. */
  hold: { track: number | null } | null;
  onPoint: (track: number | null) => void;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const field = useRef<HTMLDivElement>(null);
  const night = useRef<SVGSVGElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  // The track the label names
  const [shown, setShown] = useState<number | null>(parked);
  // The page's handlers change every render; the lens's listeners read the latest without being set up again
  const askRef = useRef(onAsk);
  const pointRef = useRef(onPoint);
  const holdRef = useRef(hold);
  useEffect(() => {
    askRef.current = onAsk;
    pointRef.current = onPoint;
    holdRef.current = hold;
  }, [onAsk, onPoint, hold]);

  // Measure once the field is on screen and again whenever it changes size
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    let boxes: Box[] | null = null;
    const measure = () => {
      boxes ??= measureBoxes(tracks);
      const all = boxes;
      const rect = el.getBoundingClientRect();
      const phone = window.innerWidth < PHONE_MAX;
      const height = phone ? 0 : rect.height;
      let bottom = 0;
      if (!phone) {
        // The map runs down to the headline (his Dec 13 look). An answer beside the headline opens over the map's
        // corner and never moves it (his Dec 14 ask), so no room is kept for one: the map takes the whole height
        const head = wordsRef.current?.firstElementChild?.getBoundingClientRect();
        bottom = head ? Math.max(150, rect.bottom - head.top + 14) : 150;
      }
      setGeo((prev) =>
        prev &&
        prev.width === rect.width &&
        prev.height === height &&
        prev.bottom === bottom &&
        prev.phone === phone &&
        prev.boxes === all
          ? prev
          : { width: rect.width, height, top: TOP, bottom, phone, boxes: all },
      );
    };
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
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, [tracks, wordsRef]);

  // The order the tracks are laid out in: round order, or on a phone the parked race first
  const order = useMemo(
    () => (geo?.phone ? phoneOrder(tracks.length, parked) : tracks.map((_, i) => i)),
    [geo?.phone, tracks, parked],
  );

  const layout: MapLayout | null = useMemo(() => {
    if (!geo || geo.width <= 0) return null;
    const boxes = order.map((i) => geo.boxes[i]);
    return geo.phone
      ? phoneLayout(boxes, geo.width)
      : laptopLayout(boxes, geo.width, geo.height, geo.top, geo.bottom);
  }, [geo, order]);

  const drawing: Drawing | null = useMemo(() => {
    if (!layout || !geo) return null;
    const scale = medianScale(layout.cells);
    return {
      width: geo.width,
      height: layout.height,
      ws: RINGS.map((w) => (w * scale) / 0.3),
      lw: (LINE * scale) / 0.3,
      placed: layout.cells.map((c, k) => ({ c, t: tracks[order[k]], track: order[k], box: geo.boxes[order[k]] })),
    };
  }, [layout, geo, order, tracks]);

  // The lens: positions are written straight to the DOM each frame, and only a change of track reaches React
  const lensState = useRef<{
    lens: Lens;
    on: boolean;
    locked: number | null;
    idleAt: number;
    tour: number;
    scrollAt: number;
    pointer: { x: number; y: number; at: number } | null;
    shown: number | null;
    // The label's lines as last measured (from its top), its height and the text they were measured for
    lines: { half: number; top: number; bottom: number }[];
    labelH: number;
    labelKey: string | null;
    // The track last sent up as pointed at, the answer's last hold acted on, and until when a phone's hold outlasts
    // the scroll it caused
    pointed: number | null;
    held: { track: number | null } | null;
    holdUntil: number;
  } | null>(null);

  useEffect(() => {
    if (!layout || !field.current || !layout.cells.length) return;
    const cells = layout.cells;
    const reduce = prefersReducedMotion();
    const phone = geo?.phone ?? false;
    const fieldWidth = geo?.width ?? 0;
    const R = layout.r;
    // order[k] is the track at cell k; cellOf[track] is its cell
    const cellOf = new Map(order.map((t, k) => [t, k]));
    const home = parked != null ? (cellOf.get(parked) ?? 0) : null;
    // The off-season's lens starts on the last race run (on a phone, the first track, where the scroll starts)
    let lastRun = tracks.length - 1;
    while (lastRun > 0 && !tracks[lastRun].winner) lastRun--;
    const start = cells[home ?? (phone ? 0 : (cellOf.get(lastRun) ?? cells.length - 1))];
    const prev = lensState.current;
    const st: NonNullable<typeof lensState.current> = {
      lens: prev?.lens ?? { x: start.x, y: start.y, tx: start.x, ty: start.y, r: 0, a: reduce ? 1 : 0 },
      on: prev?.on ?? reduce,
      locked: home,
      idleAt: performance.now(),
      tour: home ?? cellOf.get(lastRun) ?? cells.length - 1,
      scrollAt: 0,
      pointer: null,
      shown: prev?.shown ?? null,
      lines: [],
      labelH: 0,
      labelKey: null,
      pointed: prev?.pointed ?? null,
      // Only a hold that comes after this layout counts (an old one would scroll a phone for nothing)
      held: holdRef.current,
      holdUntil: 0,
    };
    if (!prev) {
      st.lens.tx = start.x;
      st.lens.ty = start.y;
    } else {
      // A new layout (a resize): go home without gliding across the page
      const c = cells[st.locked ?? home ?? 0] ?? start;
      Object.assign(st.lens, { x: c.x, y: c.y, tx: c.x, ty: c.y });
    }
    lensState.current = st;
    const el = field.current;
    const show = (k: number | null) => {
      const t = k == null ? null : order[k];
      if (t !== st.shown) {
        st.shown = t;
        setShown(t);
      }
    };
    const goTo = (k: number) => {
      st.lens.tx = cells[k].x;
      st.lens.ty = cells[k].y;
    };
    // The track the reader points at, sent up once per change
    const report = (track: number | null) => {
      if (track === st.pointed) return;
      st.pointed = track;
      pointRef.current(track);
    };
    // Hold the lens on a track (a click, keyboard focus, a race name in the answer)
    const holdOn = (k: number) => {
      st.locked = k;
      goTo(k);
      show(k);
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
      st.idleAt = performance.now() - (state.kind === "off" ? 0 : IDLE_MS - 1000);
      report(null);
    };

    // On a phone the keyboard (or a tap) can hold the lens on a track; the reader's own scroll lets it go. The scroll
    // that focusing a hidden list button causes, or the one a hold starts, doesn't count
    const onScroll = () => {
      st.scrollAt = performance.now();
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
      // A track the lens has settled on holds while the mouse is inside the lens, or within 1.6 radii, and still
      // nearest its track (on a tablet the lens is wider than the gap, so a neighbour's centre sits inside it); a
      // neighbouring track takes over as soon as the mouse is nearer to it
      if (st.locked != null) {
        const c = cells[st.locked];
        const d = Math.hypot(x - c.x, y - c.y);
        if (d < Math.max(st.lens.r + 8, R * 1.6) && nearestIndex(cells, x, y) === st.locked) return;
        st.locked = null;
      }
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
      askRef.current(trackQuestion(tracks[order[k]]));
    };
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("touchstart", onTouchStart, { passive: true });
    addEventListener("touchmove", onTouchMove, { passive: true });
    addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("click", onClick);
    // The keyboard's list moves the lens through a custom event (its buttons are outside this effect); on a phone the
    // focused track is scrolled into view
    const onFocusTrack = (e: Event) => {
      const t = (e as CustomEvent<number>).detail;
      const k = cellOf.get(t);
      if (k == null) return;
      holdOn(k);
      report(t);
      // After the browser's own scroll to the focused button
      requestAnimationFrame(() => bringIntoView(k));
    };
    el.addEventListener("map-focus", onFocusTrack);

    const lensOn = reduce ? null : window.setTimeout(() => (st.on = true), 600);
    let raf = 0;
    const frame = (t: number) => {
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
        // A mouse resting over the tracks settles the lens on the nearest one
        if (st.pointer && t - st.pointer.at > REST_MS) {
          const k = nearestIndex(cells, st.pointer.x, st.pointer.y);
          st.locked = k;
          goTo(k);
          report(order[k]);
        } else if (!st.pointer && t - st.idleAt > IDLE_MS) {
          st.idleAt = t;
          if (state.kind === "off") {
            // The tour waits while an answer is open: nothing moves on the map while it's being read
            if (!reduce && !document.querySelector("[data-answer]")) {
              st.tour = (st.tour + 1) % cells.length;
              goTo(st.tour);
            }
          } else if (home != null) {
            st.locked = home;
            goTo(home);
          }
        }
      }
      const k = reduce ? 1 : phone ? 0.3 : 0.14;
      lens.x += (lens.tx - lens.x) * k;
      lens.y += (lens.ty - lens.y) * k;
      const n = nearestIndex(cells, lens.x, lens.y);
      const big = home != null && n === home;
      show(n);
      // The label's lines, measured again whenever its words or its size change (a new track, the countdown's next
      // second, the page's font arriving after the first measure)
      const lab = label.current;
      const key = lab ? `${lab.textContent}|${lab.offsetWidth}|${lab.offsetHeight}` : null;
      if (lab && key !== st.labelKey) {
        st.labelKey = key;
        st.labelH = lab.offsetHeight;
        st.lines = Array.from(lab.querySelectorAll<HTMLElement>(":scope > span, :scope > b, :scope > em, :scope > ol > li")).map(
          (line) => {
            const range = document.createRange();
            range.selectNodeContents(line);
            return { half: range.getBoundingClientRect().width / 2 + 3, top: line.offsetTop, bottom: line.offsetTop + line.offsetHeight };
          },
        );
      }
      // Under the track, or over it when it would reach what sits below it: the headline's words or the ask box (a
      // phone's is sticky), only where they are under the label: inside the lens either way
      const fr = el.getBoundingClientRect();
      const half = (lab?.offsetWidth ?? 0) / 2;
      const cx = fr.left + Math.min(Math.max(lens.x, lens.r + 6), Math.max(lens.r + 6, fieldWidth - lens.r - 6));
      const below: (DOMRect | undefined)[] = [document.getElementById(ASK_BOX_ID)?.getBoundingClientRect()];
      if (!phone) {
        for (const words of wordsRef.current?.querySelectorAll("h1, p") ?? []) {
          const range = document.createRange();
          range.selectNodeContents(words);
          below.push(range.getBoundingClientRect());
        }
      }
      let limit = Infinity;
      for (const b of below) {
        if (b && b.width > 0 && b.left < cx + half && b.right > cx - half) limit = Math.min(limit, b.top - fr.top - 8);
      }
      // The lens grows (a little, for a long name or a podium) until its label fits inside it, in the place it takes:
      // never a caption
      const base = R * (big ? (phone ? 1.06 : 1.22) : 1);
      // (on a tablet's small cells, or with a long answer open under the headline, that can be well past its size)
      const most = Math.max(base, (phone ? fieldWidth : Math.min(fieldWidth, layout.height)) / 2 - 6);
      const above = labelTop(lens.y, Math.max(lens.r, base), st.labelH, limit) < lens.y;
      const target = labelRadius(st.lines, st.labelH, base, most, above);
      // Off, it waits unseen at 90% of its size; on, it fades in over about 300ms while it opens the last 10%
      // (ease-out), and from then its size follows its label
      if (!st.on) lens.r = target * 0.9;
      else lens.r += (target - lens.r) * (reduce ? 1 : 0.08);
      lens.a = st.on ? (reduce ? 1 : Math.min(1, lens.a + (1 - lens.a) * 0.14 + 0.004)) : 0;
      // Drawn whole: a laptop's lens on the top row sits a little lower to stay inside the map (it still shows its track)
      if (!phone) lens.y = Math.max(lens.y, lens.r + 6);
      // and a lens on the last column slides in
      const lx = Math.min(Math.max(lens.x, lens.r + 6), Math.max(lens.r + 6, fieldWidth - lens.r - 6));
      if (night.current) {
        night.current.style.clipPath = `circle(${lens.r.toFixed(1)}px at ${lx.toFixed(1)}px ${lens.y.toFixed(1)}px)`;
        night.current.style.opacity = lens.a.toFixed(3);
      }
      if (ring.current) {
        const s = ring.current.style;
        s.width = s.height = `${lens.r * 2 + 10}px`;
        s.transform = `translate(${lx}px, ${lens.y}px) translate(-50%, -50%)`;
        s.opacity = (0.9 * lens.a).toFixed(3);
      }
      if (lab) {
        const top = labelTop(lens.y, lens.r, st.labelH, limit);
        const s = lab.style;
        s.transform = `translate(${lx}px, ${top}px) translate(-50%, 0)`;
        // Clipped to the lens, in the label's own coordinates, so its shadow never smudges the light page
        s.clipPath = `circle(${lens.r.toFixed(1)}px at 50% ${(lens.y - top).toFixed(1)}px)`;
        s.opacity = lens.a.toFixed(3);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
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
    };
  }, [layout, order, parked, tracks, geo?.phone, geo?.width, state.kind, wordsRef]);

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
      className="relative touch-pan-y overflow-hidden min-[760px]:absolute min-[760px]:inset-0 min-[760px]:bottom-[var(--answer-grow,0px)] min-[1100px]:bottom-0"
      style={height ? { height } : undefined}
    >
      {drawing && (
        <>
          <DayMap drawing={drawing} uid={uid} parked={parked} kind={state.kind} lit={lit} litNow={litNow} />
          <NightMap drawing={drawing} uid={uid} parked={parked} kind={state.kind} svgRef={night} />
          <div
            ref={ring}
            data-lens-ring=""
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 rounded-full border-[1.5px] border-map-ink opacity-0"
          />
          <div
            ref={label}
            data-lens-label=""
            className="pointer-events-none absolute top-0 left-0 px-2 text-center whitespace-nowrap text-white opacity-0 [text-shadow:0_0_2px_var(--color-map-night),0_0_4px_var(--color-map-night),0_0_8px_var(--color-map-night),0_0_14px_var(--color-map-night)]"
          >
            {shownTrack && (
              <>
                <span className="block font-body text-[13px] font-medium text-map-night-text">
                  {isParked && shownTrack.day
                    ? `Round ${shownTrack.round}, ${formatRaceDate(shownTrack.day)}`
                    : `Round ${shownTrack.round}`}
                </span>
                <b className="block font-display text-[24px] leading-[1.05] font-extrabold">{shortRace(shownTrack.race)}</b>
                {isParked && state.kind === "week" ? (
                  <em className="block font-body text-[15px] font-semibold not-italic tabular-nums">
                    <CountdownLine raceStart={state.raceStart} phase={state.phase} stale={state.stale} />
                  </em>
                ) : isParked && state.kind === "after" && podium.length ? (
                  <ol className="mt-1 font-body text-[15px] leading-[1.3] font-semibold">
                    {podium.map((slot) => (
                      <li key={slot.position} style={{ color: winnerTextColor(slot.teamId) }}>
                        <i className="mr-1.5 not-italic text-map-night-text">{slot.position}</i>
                        {surnameOf(slot)}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <em
                    className="block font-body text-[15px] font-semibold not-italic"
                    style={{ color: shownTrack.winner ? winnerTextColor(shownTrack.winner.teamRef) : undefined }}
                  >
                    {trackLine(shownTrack)}
                  </em>
                )}
              </>
            )}
          </div>
        </>
      )}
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
                  onAsk(trackQuestion(t));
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
