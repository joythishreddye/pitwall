"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { ASK_BOX_ID, countdownBoxes } from "@/lib/home";
import { formatRaceDate } from "@/lib/format";
import type { PodiumPicture } from "@/lib/schemas/briefing";

type PodiumSlot = PodiumPicture["podium"][number];
import {
  PHONE_MAX,
  laptopLayout,
  medianScale,
  nearestIndex,
  phoneLayout,
  phoneOrder,
  scrollLens,
  trackLine,
  trackQuestion,
  winnerTextColor,
  type Box,
  type MapLayout,
  type MapState,
  type MapTrack,
} from "@/lib/season-map";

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
}

// The rings around each outline, in screen px at the median scale (the mockup's contour lines), and the line itself
const RINGS = [44, 35, 26, 18, 10];
const LINE = 2.2;
// The mouse lens tours the map after this long idle in the off-season; in race week and after a race it goes home
const IDLE_MS = 3500;
// A resting mouse or scroll settles the lens on a track after this long
const REST_MS = 300;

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
 * in its winner's team colour, with the round, race, winner and team. A mouse moves the lens (it tours when idle in
 * the off-season); a phone's scroll moves the tracks under it. Where the lens rests, two doors: ask the engineer
 * about that race, or open its page. Every track is also a button for the keyboard and screen readers.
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
  const doors = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  // The track the label names, and the track whose doors are open
  const [shown, setShown] = useState<number | null>(parked);
  const [selected, setSelected] = useState<number | null>(parked);

  // Measure once the field is on screen and again whenever it changes size
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    let boxes: Box[] | null = null;
    const measure = () => {
      boxes ??= measureBoxes(tracks);
      const rect = el.getBoundingClientRect();
      const phone = window.innerWidth < PHONE_MAX;
      const words = wordsRef.current?.getBoundingClientRect();
      const height = phone ? 0 : rect.height;
      const bottom = phone || !words ? 0 : Math.max(150, rect.bottom - words.top + 14);
      setGeo((prev) =>
        prev &&
        prev.width === rect.width &&
        prev.height === height &&
        prev.bottom === bottom &&
        prev.phone === phone &&
        prev.boxes === boxes
          ? prev
          : { width: rect.width, height, top: 16, bottom, phone, boxes: boxes! },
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
    return geo.phone ? phoneLayout(boxes, geo.width) : laptopLayout(boxes, geo.width, geo.height, geo.top, geo.bottom);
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
    selected: number | null;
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
    let resync = false;
    const st: NonNullable<typeof lensState.current> = {
      lens: prev?.lens ?? { x: start.x, y: start.y, tx: start.x, ty: start.y, r: 0 },
      on: prev?.on ?? reduce,
      locked: home,
      idleAt: performance.now(),
      tour: home ?? cellOf.get(lastRun) ?? cells.length - 1,
      scrollAt: 0,
      pointer: null,
      shown: prev?.shown ?? null,
      // The parked race's doors are open on arrival (race week, after a race)
      // (a resize keeps a closed selection closed, so going home below opens the parked race's doors for React too)
      selected: prev ? prev.selected : home != null ? parked : null,
    };
    if (!prev) {
      st.lens.tx = start.x;
      st.lens.ty = start.y;
    } else {
      // A new layout (a resize): go home without gliding across the page, the doors with it (the parked race's, or
      // none), so they never name a track the lens has left
      const c = cells[st.locked ?? home ?? 0] ?? start;
      Object.assign(st.lens, { x: c.x, y: c.y, tx: c.x, ty: c.y });
      resync = true;
    }
    lensState.current = st;
    const show = (k: number | null) => {
      const t = k == null ? null : order[k];
      if (t !== st.shown) {
        st.shown = t;
        setShown(t);
      }
    };
    const select = (k: number | null) => {
      const t = k == null ? null : order[k];
      if (t !== st.selected) {
        st.selected = t;
        setSelected(t);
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
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || phone) return;
      const b = el.getBoundingClientRect();
      const x = e.clientX - b.left;
      const y = e.clientY - b.top;
      // A track the lens has settled on holds while the mouse is inside the lens, near it and still nearest its track,
      // or over its label or doors (a caption and doors sit just outside the lens, so the way to them stays held); a
      // neighbouring track takes over as soon as the mouse is nearer to it and off those
      if (st.locked != null) {
        const c = cells[st.locked];
        const d = Math.hypot(x - c.x, y - c.y);
        // Inside the lens, or within 1.6 radii, holds only while the mouse is still nearest its track: on a tablet
        // the lens is wider than the gap, so a neighbour's centre sits inside it
        if (d < Math.max(st.lens.r + 8, R * 1.6) && nearestIndex(cells, x, y) === st.locked) return;
        const over = [label.current, doors.current]
          .map((n) => n?.getBoundingClientRect())
          .some(
            (r) =>
              !!r &&
              r.width > 0 &&
              e.clientX >= r.left - 16 &&
              e.clientX <= r.right + 16 &&
              e.clientY >= r.top - 16 &&
              e.clientY <= r.bottom + 16,
          );
        if (over) return;
        st.locked = null;
        select(null);
      }
      st.lens.tx = x;
      st.lens.ty = y;
      st.pointer = { x, y, at: performance.now() };
      st.idleAt = performance.now() + (state.kind === "off" ? 6000 : 0);
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      st.pointer = null;
      // Leaving the map lets go of a mouse-held track, so the tour (off-season) or the parked race comes back
      if (!phone && st.locked != null) {
        st.locked = null;
        select(null);
      }
      st.idleAt = performance.now() - (state.kind === "off" ? 0 : IDLE_MS - 1000);
    };
    const onClick = (e: MouseEvent) => {
      // The doors and the keyboard's list handle their own clicks (a key's click has no position)
      if ((e.target as HTMLElement).closest("[data-doors], [data-track-list]")) return;
      const b = el.getBoundingClientRect();
      const k = nearestIndex(cells, e.clientX - b.left, e.clientY - b.top);
      heldAt = performance.now();
      st.locked = k;
      goTo(k);
      select(k);
      show(k);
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
      select(k);
      show(k);
    };
    el.addEventListener("map-focus", onFocusTrack);

    const lensOn = reduce ? null : window.setTimeout(() => (st.on = true), 600);
    let raf = 0;
    const frame = (t: number) => {
      const lens = st.lens;
      if (resync) {
        resync = false;
        select(home);
      }
      if (phone && st.locked != null) {
        // Held by the keyboard or a tap: the lens stays on that track until the reader scrolls
      } else if (phone) {
        const top = el.getBoundingClientRect().top + window.scrollY;
        const resting = t - st.scrollAt > REST_MS;
        const at = scrollLens(cells, {
          fieldTop: top,
          scrollY: window.scrollY,
          maxScroll: document.documentElement.scrollHeight - window.innerHeight,
          viewport: window.innerHeight,
          resting,
        });
        lens.tx = at.x;
        lens.ty = at.y;
        if (resting) select(at.index);
        else select(null);
      } else if (st.locked == null) {
        // A mouse resting over the map settles the lens on the nearest track and opens its doors
        if (st.pointer && t - st.pointer.at > REST_MS) {
          const k = nearestIndex(cells, st.pointer.x, st.pointer.y);
          st.locked = k;
          goTo(k);
          select(k);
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
            select(home);
          }
        }
      }
      const k = reduce ? 1 : phone ? 0.3 : 0.14;
      lens.x += (lens.tx - lens.x) * k;
      lens.y += (lens.ty - lens.y) * k;
      const n = nearestIndex(cells, lens.x, lens.y);
      const big = home != null && n === home;
      const target = R * (big ? (phone ? 1.06 : 1.22) : 1) * (st.on ? 1 : 0);
      lens.r += (target - lens.r) * (reduce ? 1 : 0.08);
      // Drawn whole: a laptop's lens on the top row sits a little lower to stay inside the map (it still shows its track)
      if (!phone) lens.y = Math.max(lens.y, lens.r + 6);
      // and a lens on the last column slides in
      const lx = Math.min(Math.max(lens.x, lens.r + 6), Math.max(lens.r + 6, fieldWidth - lens.r - 6));
      show(n);
      if (night.current) {
        night.current.style.clipPath = `circle(${lens.r.toFixed(1)}px at ${lx.toFixed(1)}px ${lens.y.toFixed(1)}px)`;
      }
      if (ring.current) {
        const s = ring.current.style;
        s.width = s.height = `${lens.r * 2 + 10}px`;
        s.transform = `translate(${lx}px, ${lens.y}px) translate(-50%, -50%)`;
        s.opacity = lens.r > 4 ? "0.9" : "0";
      }
      // What sits under the lens (or over it, where the words and the ask box sit below: the bottom row on a
      // laptop) starts here, so nothing hides behind the ask box or covers the lens
      const room = layout.height - (geo?.bottom ?? 0);
      // Centred on the lens, but never past the field's edges (a lens on the last column)
      const keepIn = (w: number) => Math.min(Math.max(lx, w / 2 + 4), Math.max(w / 2 + 4, fieldWidth - w / 2 - 4));
      // A phone's sticky ask box sits over the column's foot: its top edge, in the field's coordinates
      const ask = phone ? document.getElementById(ASK_BOX_ID) : null;
      const askTop =
        ask && field.current ? ask.getBoundingClientRect().top - field.current.getBoundingClientRect().top : Infinity;
      let below = lens.y + lens.r + 8;
      let above = lens.y - lens.r - 8;
      // A caption over the lens puts the doors over the caption too, so neither covers the lens
      let capUp = false;
      let capBottom = 0;
      if (label.current) {
        const el = label.current;
        const s = el.style;
        const h = el.offsetHeight;
        const w = el.offsetWidth;
        const full = R * (big ? (phone ? 1.06 : 1.22) : 1);
        const at = (r: number) => Math.min(r * 0.36, r * 0.84 - h);
        // Inside the lens when every line's words fit the full-size circle at their own height (the dark ground's
        // corners may be clipped, as in the mockup); a lens too small for its words (a tablet's small cells) shows
        // the label as a caption just outside it instead, so no word is ever cut
        const top0 = at(full);
        // A label taller than its slot below the track (a podium's five lines) would rise over the track it names, so
        // it shows as a caption too
        const fits = h <= full * 0.48 && Array.from(el.querySelectorAll<HTMLElement>(":scope > span, :scope > b, :scope > em, :scope > ol > li")).every(
          (line) => {
            const range = document.createRange();
            range.selectNodeContents(line);
            const half = range.getBoundingClientRect().width / 2 + 2;
            const far = Math.max(Math.abs(top0 + line.offsetTop), Math.abs(top0 + line.offsetTop + line.offsetHeight));
            return half * half + far * far <= full * full;
          },
        );
        if (fits) {
          const dy = at(lens.r);
          s.transform = `translate(${lx}px, ${lens.y + dy}px) translate(-50%, 0)`;
          // The label's dark ground stays inside the lens: clipped to the same circle, in the label's own coordinates
          s.clipPath = `circle(${lens.r.toFixed(1)}px at 50% ${(-dy).toFixed(1)}px)`;
        } else {
          // Over the lens when the caption and the doors under it would reach the ask box (the bottom row on a laptop,
          // a short phone screen), so neither hides behind it
          const up = lens.y + lens.r + 6 + h + 8 + 52 > (phone ? askTop : room);
          // A phone's caption over the lens stays inside the map's top edge, off the line under the headline (it may
          // overlap the lens's rim a little instead)
          const top = up ? Math.max(lens.y - lens.r - 6 - h, phone ? 4 : -Infinity) : lens.y + lens.r + 6;
          s.transform = `translate(${keepIn(w)}px, ${top}px) translate(-50%, 0)`;
          s.clipPath = "none";
          if (!up || !phone) below = top + h + 8;
          capBottom = top + h;
          above = top - 8;
          capUp = up;
        }
        s.opacity = lens.r > R * 0.8 ? "1" : "0";
      }
      if (doors.current) {
        const s = doors.current.style;
        // On a phone a caption over the lens goes alone: the doors stay under the lens, clear of the headline above
        let y = (capUp && !phone) || (!phone && below + 52 > room) ? above - 44 : below;
        // A phone's sticky ask box sits over the column's foot: on a short screen the doors rise to just above it
        // (over the lens's rim), so they can always be tapped
        if (phone && Number.isFinite(askTop)) {
          const limit = askTop - 8 - 44;
          if (y > limit) {
            if (capUp) {
              // The caption is over the lens: the doors go between it and the ask box. When an answer leaves no room
              // for both, the caption gives way while the answer is open and the doors stay tappable
              y = limit;
              if (limit < capBottom + 8 && label.current) label.current.style.opacity = "0";
            } else {
              // When an answer has raised the ask box past the lens's middle, the doors go over the lens instead
              y = limit > lens.y ? limit : lens.y - lens.r - 8 - 44;
            }
          }
        }
        s.transform = `translate(${keepIn(doors.current.offsetWidth)}px, ${y}px) translate(-50%, 0)`;
        s.visibility = st.selected != null && lens.r > R * 0.5 ? "visible" : "hidden";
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
  }, [layout, order, parked, tracks, geo?.phone, geo?.bottom, geo?.width, state.kind]);

  const focusTrack = (track: number) => {
    field.current?.dispatchEvent(new CustomEvent("map-focus", { detail: track }));
  };
  // Enter on a track opens its doors and moves focus to the first, once React has drawn them for that track
  const openDoors = (track: number) => {
    focusTrack(track);
    // A few frames' grace for React to draw the doors and the lens to show them; then focus the first
    let tries = 0;
    const focusFirst = () => {
      const el = doors.current;
      const first = el?.querySelector<HTMLElement>("button, a");
      if (el && first) {
        el.style.visibility = "visible";
        first.focus();
        if (document.activeElement === first) return;
      }
      if (++tries < 10) requestAnimationFrame(focusFirst);
    };
    requestAnimationFrame(focusFirst);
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
  const selectedTrack = selected == null ? null : tracks[selected];
  const isParked = shown != null && shown === parked;
  const height = geo?.phone ? layout?.height : undefined;

  return (
    <div
      ref={field}
      data-map-field=""
      className="relative touch-pan-y overflow-hidden min-[760px]:absolute min-[760px]:inset-0"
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
            className="pointer-events-none absolute top-0 left-0 bg-map-night px-1.5 text-center whitespace-nowrap text-white opacity-0"
          >
            {shownTrack && (
              <>
                <span className="block font-body text-[13px] font-medium text-map-night-text">
                  {isParked && shownTrack.day
                    ? `Round ${shownTrack.round}, ${formatRaceDate(shownTrack.day)}`
                    : `Round ${shownTrack.round}`}
                </span>
                <b className="block font-display text-[24px] leading-[1.05] font-extrabold">{shownTrack.race}</b>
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
          <div
            ref={doors}
            data-doors=""
            className="invisible absolute top-0 left-0 z-[2] flex gap-1.5 whitespace-nowrap"
            onKeyDown={(e) => {
              // The keyboard goes on from the doors to the next track (Shift+Tab back to this one, except round 1's,
              // which leave the map backwards as they're reached that way), not to round 1
              if (e.key !== "Tab" || selected == null) return;
              const forward = !e.shiftKey && e.target === e.currentTarget.lastElementChild;
              const back = e.shiftKey && e.target === e.currentTarget.firstElementChild;
              // Back from round 1's doors leaves the map (they were entered backwards from round 1)
              if ((!forward && !back) || (back && selected === 0)) return;
              const buttons = list.current?.querySelectorAll("button");
              const next = buttons?.[back ? selected : selected + 1];
              if (next) {
                e.preventDefault();
                next.focus();
              } else {
                // Past the last track: from its button the keyboard leaves the map as usual
                buttons?.[selected]?.focus();
              }
            }}
          >
            {selectedTrack && (
              <>
                <button
                  type="button"
                  onClick={() => onAsk(trackQuestion(selectedTrack))}
                  className="flex min-h-11 cursor-pointer items-center bg-map-ink px-4 font-display text-[17px] font-bold tracking-[0.04em] text-white"
                >
                  Ask the engineer
                </button>
                <Link
                  href={`/races/${selectedTrack.id}`}
                  className="flex min-h-11 cursor-pointer items-center border-[1.5px] border-map-ink bg-map-chalk px-4 font-display text-[17px] font-bold tracking-[0.04em] text-map-ink"
                >
                  Open the race
                </Link>
              </>
            )}
          </div>
        </>
      )}
      {/* The keyboard's and screen readers' way through the map: each track a button that moves the lens to it */}
      <ol ref={list} data-track-list="" aria-label={`The ${tracks[0]?.season ?? ""} season's races`} className="sr-only">
        {tracks.map((t, i) => (
          <li key={t.round}>
            <button type="button" onFocus={() => focusTrack(i)} onClick={() => openDoors(i)}>
              {`Round ${t.round}, ${t.race}: ${t.winner ? `won by ${t.winner.surname}, ${t.winner.team}` : "not run yet"}`}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
