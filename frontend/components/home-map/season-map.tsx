"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { ASK_BOX_ID, countdownBoxes } from "@/lib/home";
import { formatRaceDate } from "@/lib/format";
import type { PodiumPicture } from "@/lib/schemas/briefing";
import { ANSWER_ROOM, answerHeight } from "./ask-box";

type PodiumSlot = PodiumPicture["podium"][number];
import {
  PHONE_MAX,
  clashes,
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
  type MapLayout,
  type MapState,
  type MapTrack,
} from "@/lib/season-map";

/** What the field measured: its size, the room the words leave, where the ask box starts (when an answer raises it
 * into the last row's band) and each outline's own box. */
interface Geometry {
  width: number;
  height: number;
  top: number;
  bottom: number;
  avoid: number | null;
  phone: boolean;
  boxes: Box[];
}

interface Lens {
  x: number;
  y: number;
  tx: number;
  ty: number;
  r: number;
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
 */
export function SeasonMap({
  tracks,
  state,
  parked,
  podium,
  wordsRef,
  onAsk,
}: {
  tracks: MapTrack[];
  state: MapState;
  parked: number | null;
  podium: PodiumSlot[];
  wordsRef: React.RefObject<HTMLDivElement | null>;
  onAsk: (question: string) => void;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const field = useRef<HTMLDivElement>(null);
  const night = useRef<SVGSVGElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  // The track the label names
  const [shown, setShown] = useState<number | null>(parked);
  // The page's ask handler changes every render; the lens's listeners read the latest without being set up again
  const askRef = useRef(onAsk);
  useEffect(() => {
    askRef.current = onAsk;
  }, [onAsk]);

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
      let avoid: number | null = null;
      if (!phone) {
        // The map runs down to the headline (his Dec 13 look), not to the top of an ask box an answer has raised
        const head = wordsRef.current?.firstElementChild?.getBoundingClientRect();
        bottom = head ? Math.max(150, rect.bottom - head.top + 14) : 150;
        // Beside the headline (from 1100px) an answer raises the ask box into the last row's band. The map keeps the
        // room the most an answer can take free from the start, so an answer never moves it (his Dec 14 ask): the
        // last row sits left of that room, or, when it can't, the map ends above it
        const box = document.getElementById(ASK_BOX_ID);
        const ask = box?.getBoundingClientRect();
        if (box && ask && ask.left > rect.left + rect.width / 2) {
          const rest = ask.top + answerHeight(box);
          const from = { left: Math.round(ask.left - rect.left - 16), top: Math.round(rest - ANSWER_ROOM - rect.top) };
          if (clashes(laptopLayout(all, rect.width, height, TOP, bottom).cells, from)) {
            if (!clashes(laptopLayout(all, rect.width, height, TOP, bottom, from.left).cells, from)) avoid = from.left;
            else bottom = Math.max(bottom, rect.bottom - (rest - ANSWER_ROOM) + 14);
          }
        }
      }
      setGeo((prev) =>
        prev &&
        prev.width === rect.width &&
        prev.height === height &&
        prev.bottom === bottom &&
        prev.avoid === avoid &&
        prev.phone === phone &&
        prev.boxes === all
          ? prev
          : { width: rect.width, height, top: TOP, bottom, avoid, phone, boxes: all },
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
      : laptopLayout(boxes, geo.width, geo.height, geo.top, geo.bottom, geo.avoid);
  }, [geo, order]);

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
      lens: prev?.lens ?? { x: start.x, y: start.y, tx: start.x, ty: start.y, r: 0 },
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

    // On a phone the keyboard (or a tap) can hold the lens on a track; the reader's own scroll lets it go. The scroll
    // that focusing a hidden list button causes comes within the first moments, so it doesn't count
    let heldAt = 0;
    const onScroll = () => {
      st.scrollAt = performance.now();
      if (phone && st.locked != null && st.scrollAt - heldAt > 800) st.locked = null;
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
      if (phone && touchY != null && y != null && Math.abs(y - touchY) > 10) st.locked = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (phone && !inAsk(e)) st.locked = null;
    };
    const el = field.current;
    const area = trackArea(cells, AREA_PAD);
    // The mouse leaving the tracks (or the map) lets go of a mouse-held track, so the tour (off-season) or the parked
    // race comes back
    const leave = () => {
      st.pointer = null;
      if (!phone && st.locked != null) st.locked = null;
      st.idleAt = performance.now() - (state.kind === "off" ? 0 : IDLE_MS - 1000);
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
      heldAt = performance.now();
      st.locked = k;
      goTo(k);
      show(k);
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
    // The keyboard's list moves the lens through a custom event (its buttons are outside this effect)
    const onFocusTrack = (e: Event) => {
      const t = (e as CustomEvent<number>).detail;
      const k = cellOf.get(t);
      if (k == null) return;
      heldAt = performance.now();
      st.locked = k;
      goTo(k);
      show(k);
    };
    el.addEventListener("map-focus", onFocusTrack);

    const lensOn = reduce ? null : window.setTimeout(() => (st.on = true), 600);
    let raf = 0;
    const frame = (t: number) => {
      const lens = st.lens;
      if (phone && st.locked != null) {
        // Held by the keyboard or a tap: the lens stays on that track until the reader scrolls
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
        } else if (!st.pointer && t - st.idleAt > IDLE_MS) {
          st.idleAt = t;
          if (state.kind === "off") {
            if (!reduce) {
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
      const target = labelRadius(st.lines, st.labelH, base, most, above) * (st.on ? 1 : 0);
      lens.r += (target - lens.r) * (reduce ? 1 : 0.08);
      // Drawn whole: a laptop's lens on the top row sits a little lower to stay inside the map (it still shows its track)
      if (!phone) lens.y = Math.max(lens.y, lens.r + 6);
      // and a lens on the last column slides in
      const lx = Math.min(Math.max(lens.x, lens.r + 6), Math.max(lens.r + 6, fieldWidth - lens.r - 6));
      if (night.current) {
        night.current.style.clipPath = `circle(${lens.r.toFixed(1)}px at ${lx.toFixed(1)}px ${lens.y.toFixed(1)}px)`;
      }
      if (ring.current) {
        const s = ring.current.style;
        s.width = s.height = `${lens.r * 2 + 10}px`;
        s.transform = `translate(${lx}px, ${lens.y}px) translate(-50%, -50%)`;
        s.opacity = lens.r > 4 ? "0.9" : "0";
      }
      if (lab) {
        const top = labelTop(lens.y, lens.r, st.labelH, limit);
        const s = lab.style;
        s.transform = `translate(${lx}px, ${top}px) translate(-50%, 0)`;
        // Clipped to the lens, in the label's own coordinates, so its shadow never smudges the light page
        s.clipPath = `circle(${lens.r.toFixed(1)}px at 50% ${(lens.y - top).toFixed(1)}px)`;
        s.opacity = lens.r > R * 0.8 ? "1" : "0";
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

  const scale = layout ? medianScale(layout.cells) : 0.3;
  const ws = RINGS.map((w) => (w * scale) / 0.3);
  const lw = (LINE * scale) / 0.3;
  const cells = layout?.cells ?? [];
  const placed = cells.map((c, k) => ({ c, t: tracks[order[k]], track: order[k] }));
  const transform = (c: (typeof cells)[number], b: Box) =>
    `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${c.rot}) scale(${c.s.toFixed(4)}) translate(${(-b.cx).toFixed(1)} ${(-b.cy).toFixed(1)})`;
  const px = (c: (typeof cells)[number], v: number) => (c.s > 0 ? v / c.s : 0).toFixed(1);
  const parkedColor = (t: MapTrack) =>
    state.kind === "week" ? "var(--color-pw-red)" : state.kind === "after" && t.winner ? t.color : undefined;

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
      {layout && geo && (
        <>
          <svg
            aria-hidden="true"
            className="absolute inset-0 block h-full w-full"
            viewBox={`0 0 ${geo.width} ${layout.height}`}
          >
            <defs>
              {tracks.map((t) => (
                <path key={t.round} id={`${uid}-t${t.round}`} d={t.d} />
              ))}
            </defs>
            {ws.map((w) =>
              placed.map(({ c, t, track }) => (
                <g key={`${w}-${t.round}`} transform={transform(c, geo.boxes[track])} fill="none" strokeLinejoin="round">
                  <use href={`#${uid}-t${t.round}`} style={{ stroke: "var(--color-map-line)" }} strokeWidth={px(c, w + 0.9)} />
                  <use href={`#${uid}-t${t.round}`} style={{ stroke: "var(--color-map-chalk)" }} strokeWidth={px(c, w)} />
                </g>
              )),
            )}
            {placed.map(({ c, t, track }) => (
              <g key={t.round} transform={transform(c, geo.boxes[track])} fill="none" strokeLinejoin="round" strokeLinecap="round">
                <path
                  d={t.d}
                  pathLength={1}
                  className="animate-map-draw [stroke-dasharray:1] [stroke-dashoffset:1] motion-reduce:animate-none motion-reduce:[stroke-dashoffset:0]"
                  style={{ stroke: (track === parked && parkedColor(t)) || "var(--color-map-ink)", animationDelay: `${t.round * 45}ms` }}
                  strokeWidth={px(c, lw)}
                />
              </g>
            ))}
          </svg>
          <svg
            ref={night}
            aria-hidden="true"
            className="absolute inset-0 block h-full w-full"
            style={{ clipPath: "circle(0px at 50% 50%)" }}
            viewBox={`0 0 ${geo.width} ${layout.height}`}
          >
            <rect width={geo.width} height={layout.height} style={{ fill: "var(--color-map-night)" }} />
            {ws.map((w) =>
              placed.map(({ c, t, track }) => (
                <g key={`${w}-${t.round}`} transform={transform(c, geo.boxes[track])} fill="none" strokeLinejoin="round">
                  <use href={`#${uid}-t${t.round}`} stroke={t.color} strokeOpacity={0.22} strokeWidth={px(c, w + 0.9)} />
                  <use href={`#${uid}-t${t.round}`} style={{ stroke: "var(--color-map-night)" }} strokeWidth={px(c, w)} />
                </g>
              )),
            )}
            {placed.map(({ c, t, track }) => {
              const col = (track === parked && parkedColor(t)) || t.color;
              return (
                <g key={t.round} transform={transform(c, geo.boxes[track])} fill="none" strokeLinejoin="round" strokeLinecap="round">
                  <use href={`#${uid}-t${t.round}`} style={{ stroke: col }} strokeOpacity={0.35} strokeWidth={px(c, lw * 4.2)} />
                  <use href={`#${uid}-t${t.round}`} style={{ stroke: col }} strokeWidth={px(c, lw * 1.7)} />
                  <use href={`#${uid}-t${t.round}`} stroke="white" strokeOpacity={0.8} strokeWidth={px(c, lw * 0.45)} />
                </g>
              );
            })}
          </svg>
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
      <ol data-track-list="" aria-label={`The ${tracks[0]?.season ?? ""} season's races`} className="sr-only">
        {tracks.map((t, i) => (
          <li key={t.round}>
            <button
              type="button"
              onFocus={() => focusTrack(i)}
              onClick={() => {
                focusTrack(i);
                onAsk(trackQuestion(t));
              }}
            >
              {`Round ${t.round}, ${t.race}: ${t.winner ? `won by ${t.winner.surname}, ${t.winner.team}` : "not run yet"}`}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
