/**
 * The race page's star: a chequered flag with a race drawn across it. It draws one car's place by lap, or splits the
 * flag open along two cars' lines so the space between them is the seconds between them. The hand, a finger or the arrow
 * keys drive the car.
 *
 * Plain canvas and transforms, no React state: the hand has to be followed on every frame. The markup is the caller's;
 * the parts are found by their data-f names (see FlagParts).
 */
import { between, startPlace, type Car, type RaceLaps } from "./laps";
import { ordinal, pauseAt, type Mark, type View } from "./story";

export interface FlagOptions {
  /** The lap under the hand (or at rest, the last) and whether a hand or an answer is moving through the race */
  onLap?: (lap: number, exploring: boolean) => void;
  /** The opening (or an answer's drawing) has ended */
  onSettled?: () => void;
}

/** What the flag draws: a race, the part of it on show, and the colours of its cars. */
export interface Drawing {
  race: RaceLaps;
  /** A car's team colour as a hex */
  colour: (car: Car) => string;
  view: View;
  marks?: Mark[];
  play?: "none" | "intro" | "answer";
}

const CHALK = "#E6E8E8";
const INK = "#15171B";
const SAMPLES = 20;
const PI = Math.PI;

const BARE: View = { kind: "drive", driver: "", from: 0, to: 1 };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/* The cloth's top and bottom edges, as shares of the picture's height, at 13 points across. CLIMB rises with a race that
   starts at the back and ends in front; LEVEL carries a line that starts at the top, and the two halves of a split flag. */
const CLIMB_TOP = [0.403, 0.285, 0.161, 0.109, 0.121, 0.163, 0.194, 0.211, 0.158, 0.111, 0.1, 0.115, 0.139];
const CLIMB_BOTTOM = [0.853, 0.898, 0.859, 0.736, 0.641, 0.673, 0.818, 0.916, 0.885, 0.744, 0.613, 0.575, 0.632];
const PHONE_TOP = [0.425, 0.304, 0.204, 0.155, 0.159, 0.204, 0.227, 0.242, 0.188, 0.145, 0.148, 0.164, 0.183];
const PHONE_BOTTOM = [0.817, 0.858, 0.828, 0.735, 0.652, 0.692, 0.819, 0.893, 0.851, 0.733, 0.635, 0.604, 0.643];
const LEVEL_TOP = [0.185, 0.127, 0.105, 0.122, 0.162, 0.194, 0.184, 0.143, 0.106, 0.118, 0.162, 0.185, 0.145];
const LEVEL_BOTTOM = [0.846, 0.884, 0.853, 0.807, 0.814, 0.866, 0.898, 0.866, 0.813, 0.798, 0.843, 0.884, 0.852];

function curve(a: number[], u: number): number {
  const t = clamp(u, 0, 1) * (a.length - 1);
  const i = Math.min(a.length - 2, Math.floor(t));
  const f = t - i;
  const p = a[Math.max(0, i - 1)];
  const q = a[i];
  const r = a[i + 1];
  const s = a[Math.min(a.length - 1, i + 2)];
  const m = (r - p) * 0.5;
  const n = (s - q) * 0.5;
  return q + m * f + (3 * (r - q) - 2 * m - n) * f * f + (2 * (q - r) + m + n) * f * f * f;
}

/** A smooth line through lap values that never overshoots one, so a car is never drawn in a place it didn't hold. */
export function through(a: number[], at: number): number {
  if (a.length < 2) return a[0] ?? 0;
  const t = clamp(at, 0, a.length - 1);
  const i = Math.min(a.length - 2, Math.floor(t));
  const f = t - i;
  const b = a[i];
  const d = a[i + 1] - b;
  const prev = i ? b - a[i - 1] : d;
  const next = i + 2 < a.length ? a[i + 2] - a[i + 1] : d;
  const m = prev * d > 0 ? (2 * prev * d) / (prev + d) : 0;
  const n = next * d > 0 ? (2 * next * d) / (next + d) : 0;
  return b + m * f + (3 * d - 2 * m - n) * f * f + (m + n - 2 * d) * f * f * f;
}

/** Laps with no gap (a red flag) take a straight line between the laps around them. */
function filled(values: (number | null)[]): number[] {
  const known = values.flatMap((v, i) => (v === null ? [] : [i]));
  return values.map((v, i) => {
    if (v !== null) return v;
    const a = [...known].reverse().find((k) => k < i);
    const b = known.find((k) => k > i);
    if (a === undefined) return b === undefined ? 0 : (values[b] as number);
    if (b === undefined) return values[a] as number;
    return mix(values[a] as number, values[b] as number, (i - a) / (b - a));
  });
}

/**
 * Its places as its line draws them: the last one is the official finish, stewards' changes included. A disqualified car
 * has none, so its line ends where it crossed the line.
 */
export function linePlaces(car: Car): number[] {
  const p = [...car.places];
  if (!car.out && !car.disqualified && p.length > 1) p[p.length - 1] = car.finish;
  return p;
}

interface Point {
  x: number;
  y: number;
}

const PARTS = [
  "picture", "car", "left", "left-number", "left-caption", "right", "right-number", "right-caption",
  "reading", "reading-lap", "reading-value", "reading-amount", "name-a", "name-b",
] as const;
type Part = (typeof PARTS)[number];

type Phase = "rest" | "intro" | "answer";

export class Flag {
  private parts = {} as Record<Part, HTMLElement>;
  private markEls: HTMLElement[];
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  /** Null until there's a race to draw: the flag is bare cloth, in pencil */
  private drawing: Drawing | null = null;
  private marks: { lap: number; el: HTMLElement; x: number; y: number }[] = [];

  private W = 0;
  private H = 0;
  private dpr = 1;
  private mobile = false;
  private left = 0;
  private x0 = 0;
  private span = 1;
  private skew = 0;
  private thread = 0;
  private carWidth = 0;
  private colour = "#27F4D2";
  private offsets: number[] = [0, 0];
  private points = 1;
  private lineA: Path2D | null = null;
  private lineB: Path2D | null = null;
  private lowest = 6;
  /** How much the cloth climbs at its left and right ends: 1 is CLIMB, 0 is LEVEL */
  private climb: [number, number] = [1, 1];
  private paper: HTMLCanvasElement | null = null;
  private pencil: HTMLCanvasElement | null = null;
  private fabricKey = "";
  private names: { x: number; d: number; sign: number; width: number } | null = null;

  private playhead = 0;
  private manual = false;
  private phase: Phase = "rest";
  private phaseStart: number | null = null;
  private frameId = 0;
  private shown = "";
  private pointer: { id: number; x: number; y: number; drag: boolean; upDown: boolean } | null = null;
  private still = window.matchMedia("(prefers-reduced-motion: reduce)");
  private narrow = window.matchMedia("(max-width: 760px)");
  private off = new AbortController();
  private watch: ResizeObserver;

  constructor(
    private star: HTMLElement,
    private options: FlagOptions = {},
  ) {
    for (const name of PARTS) {
      const el = star.querySelector<HTMLElement>(`[data-f="${name}"]`);
      if (!el) throw new Error(`the flag has no ${name}`);
      this.parts[name] = el;
    }
    this.markEls = [...star.querySelectorAll<HTMLElement>('[data-f="mark"]')];
    this.canvas = this.parts.picture as unknown as HTMLCanvasElement;
    this.ctx = this.canvas.getContext("2d") as CanvasRenderingContext2D;
    this.listen();
    this.watch = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      if (Math.abs(r.width - this.W) > 0.5 || Math.abs(r.height - this.H) > 0.5) this.measure();
    });
    this.watch.observe(star);
  }

  destroy() {
    this.off.abort();
    this.watch.disconnect();
    cancelAnimationFrame(this.frameId);
  }

  /**
   * Draws a race, or bare cloth for null. The opening unfurls the flag; an answer drives through its laps; otherwise
   * it's there at once.
   */
  show(drawing: Drawing | null) {
    this.stop();
    this.drawing = drawing;
    this.manual = false;
    const { marks = [], play = "none" } = drawing ?? {};
    this.marks = marks.slice(0, this.markEls.length).map((m, i) => ({ lap: m.lap, el: this.markEls[i], x: 0, y: 0 }));
    this.markEls.forEach((el, i) => {
      const m = marks[i];
      el.hidden = !m;
      if (!m) return;
      el.replaceChildren(node("span", `Lap ${m.lap}`), node("strong", m.text));
    });
    this.shown = "";
    if (!this.W) this.measure();
    else this.course();
    const end = this.end();
    if (play === "none" || this.still.matches) {
      this.playhead = end;
      this.manual = play === "answer" && (this.split || end < this.high);
      this.options.onSettled?.();
    } else {
      this.phase = play;
      this.playhead = this.low;
    }
    this.draw();
  }

  seek(lap: number) {
    if (this.fixed) return;
    this.stop();
    this.manual = true;
    this.playhead = clamp(lap, this.low, this.high);
    this.draw();
  }

  /** Moves by the arrow keys; true when the key was one of the flag's. */
  key(event: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): boolean {
    if (this.fixed || event.ctrlKey || event.metaKey || event.altKey) return false;
    const p = this.playhead;
    const to: Record<string, number> = {
      ArrowLeft: Math.ceil(p - 1e-7) - 1,
      ArrowDown: Math.ceil(p - 1e-7) - 1,
      ArrowRight: Math.floor(p + 1e-7) + 1,
      ArrowUp: Math.floor(p + 1e-7) + 1,
      PageDown: p - 5,
      PageUp: p + 5,
      Home: this.low,
      End: this.high,
    };
    if (!(event.key in to)) return false;
    this.seek(to[event.key]);
    return true;
  }

  /** Reads its size again and redraws. */
  private measure() {
    const rect = this.star.getBoundingClientRect();
    this.W = rect.width;
    this.H = rect.height;
    if (this.W <= 0 || this.H <= 0) return;
    this.left = rect.left;
    this.mobile = this.narrow.matches;
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const { W, H, mobile } = this;
    this.carWidth = mobile ? clamp(W * 0.155, 48, 70) : clamp(W * 0.069, 72, 129);
    const margin = mobile ? Math.max(this.carWidth * 0.51, 25) : clamp(Math.max(W * 0.065, this.carWidth * 0.5 + 49), 84, 127);
    this.x0 = margin;
    this.span = Math.max(1, W - 2 * margin);
    this.skew = mobile ? Math.min(W * 0.083, H * 0.09) : Math.min(H * 0.18, W * 0.067);
    this.thread = mobile ? clamp(W * 0.0135, 4.4, 6.2) : clamp(W * 0.0059, 6.2, 10.8);
    this.parts.car.style.width = `${this.carWidth}px`;
    sized(this.canvas, W, H, this.dpr);
    this.fabricKey = "";
    this.course();
    this.shown = "";
    this.draw();
  }

  // ── The race on the flag ───────────────────────────────────────────────────

  /** No hand on it: there's no race yet, or nothing known between its start and its finish */
  private get fixed() {
    return !this.drawing || this.drawing.race.ends;
  }
  private get race() {
    return (this.drawing as Drawing).race;
  }
  private get view(): View {
    return this.drawing?.view ?? BARE;
  }
  private get split() {
    return this.view.kind === "gap";
  }
  private get low() {
    return this.view.from;
  }
  private get high() {
    return this.view.to;
  }
  private get x1() {
    return this.x0 + this.span;
  }
  private get a(): Car {
    return this.race.by[this.view.kind === "gap" ? this.view.drivers[0] : this.view.driver];
  }
  private get b(): Car | null {
    return this.view.kind === "gap" ? this.race.by[this.view.drivers[1]] : null;
  }
  private end() {
    return this.view.kind === "drive" && this.view.stop !== undefined ? this.view.stop : this.high;
  }

  /** The place's share of the picture's height, 1st at the top; the front places get the most room. */
  private depth(place: number) {
    const t = clamp((place - 1) / (this.lowest - 1), 0, 1);
    return 0.62 * t + 0.38 * Math.sqrt(t);
  }

  private course() {
    const { low, high, H, mobile } = this;
    const { drawing } = this;
    this.star.classList.toggle("bare", !drawing);
    if (!drawing) {
      this.climb = [0, 0];
      this.lineA = this.lineB = null;
      this.names = null;
      this.reweave("bare");
      return;
    }
    const { a, b } = this;
    this.colour = drawing.colour(a);
    this.star.style.setProperty("--team", this.colour);
    this.points = (high - low) * SAMPLES;
    let values: number[];
    let most = 1;
    if (b) {
      values = filled(Array.from({ length: high - low + 1 }, (_, i) => between(a, b, low + i)));
      most = Math.max(0.5, ...values.map(Math.abs));
      this.climb = [0, 0];
    } else {
      const places = linePlaces(a);
      values = places.slice(low, high + 1);
      this.lowest = Math.max(6, ...values);
      this.climb = [this.depth(values[0]), 1 - this.depth(values[values.length - 1])];
      if (this.climb[0] > 0.97) this.climb[0] = 1;
    }
    // On the level cloth the top place sits a little lower, so a car that led all day still drives on the flag
    const top = mix(mobile ? 0.29 : 0.272, mobile ? 0.226 : 0.194, Math.min(...this.climb));
    this.offsets = Array.from({ length: this.points + 1 }, (_, i) => {
      const v = through(values, i / SAMPLES);
      return b ? (H * (mobile ? 0.213 : 0.225) * v) / most : H * mix(top, mobile ? 0.772 : 0.792, this.depth(v));
    });
    this.lineA = this.line("A", 1);
    this.lineB = b ? this.line("B", 1) : null;
    this.reweave(b ? "split" : "whole");
    this.placeNames();
    this.label();
  }

  /** Weaves the cloth again only when its shape or size has changed. */
  private reweave(shape: "bare" | "split" | "whole") {
    const key = [shape === "bare" ? "whole" : shape, ...this.climb.map((c) => c.toFixed(3)), this.W, this.H, this.dpr].join("/");
    if (key === this.fabricKey) return;
    this.weave();
    this.fabricKey = key;
  }

  private label() {
    const { parts, a, b, low, high, H, W, race } = this;
    this.star.classList.toggle("gap", this.split);
    parts.left.style.top = `${b ? H * 0.5 : this.offsets[0]}px`;
    parts.right.style.top = `${b ? H * 0.5 : this.offsets[this.points]}px`;
    if (b) {
      parts["left-number"].textContent = String(low);
      parts["right-number"].textContent = String(high);
      parts["left-caption"].textContent = "Lap";
      parts["right-caption"].textContent = "Lap";
    } else {
      const places = linePlaces(a);
      writePlace(parts["left-number"], low === 0 ? startPlace(a) : places[low]);
      writePlace(parts["right-number"], places[high]);
      parts["left-caption"].textContent = low === 0 ? "Start" : `Lap ${low}`;
      parts["right-caption"].textContent = race.ends ? "Finish" : a.out && high === a.laps ? `Out, lap ${high}` : high === a.laps ? (a.disqualified ? "Disqualified" : "Finish") : `Lap ${high}`;
    }
    parts["name-a"].lastChild!.textContent = a.last;
    parts["name-b"].lastChild!.textContent = b?.last ?? "";
    this.marks.forEach((m, i) => {
      m.x = this.x0 + (this.span * (m.lap - low)) / (high - low);
      // The middle one of three hangs a line lower, so long labels never meet
      m.y = this.marks.length === 3 && i === 1 ? H * 0.087 : Math.max(4, H * 0.016);
      m.el.style.left = `${m.x}px`;
      m.el.style.top = `${m.y}px`;
      m.el.hidden = this.mobile || this.split || (i === 2 && W < 860);
    });
    const s = this.star;
    if (race.ends) {
      const places = linePlaces(a);
      s.setAttribute("aria-label", `${a.last} started ${a.fromPits ? "from the pit lane" : ordinal(a.start)} and finished ${ordinal(places[1])}`);
      return;
    }
    s.setAttribute("aria-valuemin", String(low));
    s.setAttribute("aria-valuemax", String(high));
    s.setAttribute("aria-label", b ? `The time between ${a.last} and ${b.last}, lap by lap` : `${a.last}'s race, lap by lap`);
  }

  private xAt(lap: number) {
    return this.x0 + (this.span * (lap - this.low)) / (this.high - this.low);
  }
  private offsetAt(lap: number) {
    const t = clamp((lap - this.low) * SAMPLES, 0, this.points);
    const i = Math.floor(t);
    return mix(this.offsets[i], this.offsets[Math.min(this.points, i + 1)], t - i);
  }
  private pointAt(lap: number, which: "A" | "B", spread: number): Point {
    const d = this.offsetAt(lap);
    return { x: this.xAt(lap), y: this.split ? this.H * 0.5 + (which === "B" ? -d : d) * spread : d };
  }
  private line(which: "A" | "B", spread: number) {
    const path = new Path2D();
    for (let i = 0; i <= this.points; i++) {
      const x = this.x0 + (this.span * i) / this.points;
      const d = this.offsets[i];
      const y = this.split ? this.H * 0.5 + (which === "B" ? -d : d) * spread : d;
      if (i) path.lineTo(x, y);
      else path.moveTo(x, y);
    }
    return path;
  }

  /** Where the two names fit inside the split: the widest stretch, a little away from the ends. */
  private placeNames() {
    this.names = null;
    if (!this.split) return;
    const { mobile, W, x0, x1, span, low, high } = this;
    const longest = Math.max(this.a.last.length, this.b?.last.length ?? 0);
    const letter = mobile ? 6.6 : W < 1120 ? 7.8 : 9.4;
    const width = Math.max(mobile ? 76 : W < 1120 ? 100 : 126, 40 + longest * letter);
    const half = width / 2;
    const clear = mobile ? 5 : 15;
    const first = x0 + half + clear;
    const last = x1 - half - clear;
    if (last <= first) return;
    let best = -1;
    let chosen: Flag["names"] = null;
    for (let k = 0; k <= 160; k++) {
      const x = mix(first, last, k / 160);
      const lap = (xx: number) => low + ((xx - x0) / span) * (high - low);
      const sign = this.offsetAt(lap(x)) < 0 ? -1 : 1;
      let least = Infinity;
      for (let j = 0; j <= 12; j++) least = Math.min(least, this.offsetAt(lap(x - half + (width * j) / 12)) * sign);
      const score = least + Math.min(x - x0, x1 - x, span * 0.16) * 0.027;
      if (score > best) {
        best = score;
        chosen = { x, d: least, sign, width };
      }
    }
    if (chosen && chosen.d > (mobile ? 23 : 35)) this.names = chosen;
  }

  // ── The cloth ──────────────────────────────────────────────────────────────

  private edge(which: "top" | "bottom", t: number) {
    const [climb, level] =
      which === "top" ? [this.mobile ? PHONE_TOP : CLIMB_TOP, LEVEL_TOP] : [this.mobile ? PHONE_BOTTOM : CLIMB_BOTTOM, LEVEL_BOTTOM];
    if (this.split) return curve(level, t);
    // Under one car's line the level cloth lies a little lower and flatter, clear of the words above it
    const flat = which === "top" ? 0.1 + 0.6 * curve(level, t) : curve(level, t);
    return mix(flat, curve(climb, t), mix(this.climb[0], this.climb[1], ease(t)));
  }

  private cloth(u: number, v: number): Point {
    const t = clamp(u, 0, 1);
    const bow = Math.sin(PI * v);
    const tilt = 0.74 + 0.26 * Math.cos(2 * PI * t);
    const w = this.split ? 0 : mix(this.climb[0], this.climb[1], ease(t));
    const pivot = mix(0.5, 0.82 - 0.7 * t, w);
    return {
      x:
        this.x0 +
        this.span * t +
        this.skew * (pivot - v) * tilt +
        this.skew * 0.2 * bow * Math.sin(4 * PI * t - 0.3) +
        this.span * (this.mobile ? 0.006 : 0.012) * Math.sin(4 * PI * t),
      y:
        this.H *
        (mix(this.edge("top", t), this.edge("bottom", t), v) +
          bow * (0.018 * Math.sin(2 * PI * t - 0.7) + 0.008 * Math.sin(6 * PI * t + 0.35))),
    };
  }

  private along(path: Path2D, u0: number, u1: number, v: number, count: number, first: boolean) {
    for (let i = 0; i <= count; i++) {
      const p = this.cloth(mix(u0, u1, i / count), v);
      if (i === 0 && first) path.moveTo(p.x, p.y);
      else path.lineTo(p.x, p.y);
    }
  }
  private across(path: Path2D, u: number, v0: number, v1: number, count: number, first: boolean) {
    for (let i = 0; i <= count; i++) {
      const p = this.cloth(u, mix(v0, v1, i / count));
      if (i === 0 && first) path.moveTo(p.x, p.y);
      else path.lineTo(p.x, p.y);
    }
  }
  private patch(path: Path2D, u0: number, u1: number, v0: number, v1: number, steps: number) {
    this.along(path, u0, u1, v0, steps, true);
    this.across(path, u1, v0, v1, 12, false);
    this.along(path, u1, u0, v1, steps, false);
    this.across(path, u0, v1, v0, 12, false);
    path.closePath();
  }

  /** Weaves the flag once into two pictures: the paper it's printed on, and the pencil of the part still to come. */
  private weave() {
    const { W, H, dpr, mobile, span } = this;
    this.paper = document.createElement("canvas");
    this.pencil = document.createElement("canvas");
    const c = sized(this.paper, W, H, dpr);
    const faint = sized(this.pencil, W, H, dpr);
    const shade = (stops: [number, string][]) => {
      const g = c.createLinearGradient(0, 0, W, 0);
      for (const [at, colour] of stops) g.addColorStop(at, colour);
      return g;
    };
    const rows = mobile ? 5 : 6;
    const cols = mobile ? clamp(Math.round(span / (H * 0.105)), 6, 12) : clamp(2 * Math.round(span / (H * 0.225)), 14, 28);
    const divisions = cols * 18;
    const outline = new Path2D();
    this.patch(outline, 0, 1, 0, 1, divisions);
    const checks = new Path2D();
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) if ((i + j) % 2 === 0) this.patch(checks, i / cols, (i + 1) / cols, j / rows, (j + 1) / rows, 18);

    const contours = mobile ? 5 : 7;
    for (let j = contours; j > 0; j--) {
      const pad = j * (mobile ? 0.01 : 0.0073);
      const grow = j * (mobile ? 1.95 : 3.05);
      const ring = new Path2D();
      const go = (p: Point, dx: number, first = false) => (first ? ring.moveTo(p.x + dx, p.y) : ring.lineTo(p.x + dx, p.y));
      for (let k = 0; k <= divisions; k++) go(this.cloth(k / divisions, -pad), grow * ((2 * k) / divisions - 1), k === 0);
      for (let k = 1; k <= 30; k++) go(this.cloth(1, mix(-pad, 1 + pad, k / 30)), grow);
      for (let k = divisions; k >= 0; k--) go(this.cloth(k / divisions, 1 + pad), grow * ((2 * k) / divisions - 1));
      for (let k = 1; k <= 30; k++) go(this.cloth(0, mix(1 + pad, -pad, k / 30)), -grow);
      ring.closePath();
      c.lineWidth = mobile ? 0.65 : 0.76;
      c.strokeStyle = `rgba(111,122,131,${0.64 - j * 0.055})`;
      c.stroke(ring);
    }

    c.fillStyle = shade([
      [0, "#D1D6D8"], [0.09, "#EFF1F0"], [0.19, "#F6F7F5"], [0.277, "#D1D6D8"], [0.34, "#E4E8E8"], [0.445, "#F7F8F6"], [0.543, "#E2E5E6"],
      [0.615, "#CBD1D4"], [0.715, "#EFF1F1"], [0.813, "#F8F9F7"], [0.902, "#D9DDDE"], [1, "#E6E9E8"],
    ]);
    c.fill(outline);
    const threads = new Path2D();
    const count = rows * clamp(Math.round((H * 0.64) / (rows * (mobile ? 2.9 : 3.05))), 10, 29);
    for (let j = 0; j < count; j++) this.along(threads, 0, 1, (j + 0.5) / count, divisions, true);
    c.strokeStyle = "rgba(91,102,111,.43)";
    c.lineWidth = mobile ? 0.55 : 0.64;
    c.stroke(threads);
    c.fillStyle = shade([
      [0, "#181C21"], [0.085, "#33383E"], [0.175, "#535A60"], [0.277, "#191C20"], [0.345, "#2F3439"], [0.435, "#4D5359"], [0.535, "#383E43"],
      [0.615, "#171B20"], [0.71, "#373D43"], [0.803, "#50565C"], [0.896, "#20252A"], [1, "#373D43"],
    ]);
    c.fill(checks);
    c.save();
    c.clip(checks);
    c.lineWidth = mobile ? 0.78 : 0.85;
    c.strokeStyle = "rgba(238,241,240,.60)";
    c.stroke(threads);
    const warp = new Path2D();
    const fibres = cols * (mobile ? 6 : 9);
    for (let k = 1; k < fibres; k++) this.across(warp, k / fibres, 0, 1, 22, true);
    c.lineWidth = 0.52;
    c.strokeStyle = "rgba(228,233,234,.14)";
    c.stroke(warp);
    c.restore();
    const seams = new Path2D();
    for (let i = 1; i < rows; i++) this.along(seams, 0, 1, i / rows, divisions, true);
    c.strokeStyle = "rgba(53,61,67,.38)";
    c.lineWidth = 0.7;
    c.stroke(seams);
    const hem = new Path2D();
    this.along(hem, 0, 1, 0.006, divisions, true);
    this.along(hem, 0, 1, 0.994, divisions, true);
    c.strokeStyle = "rgba(242,245,244,.86)";
    c.lineWidth = 1;
    c.stroke(hem);
    c.strokeStyle = "rgba(32,38,44,.88)";
    c.lineWidth = mobile ? 0.85 : 1.1;
    c.stroke(outline);

    faint.save();
    faint.globalAlpha = 0.39;
    faint.drawImage(this.paper, 0, 0, W, H);
    faint.restore();
    for (const [path, colour, width] of [
      [checks, "rgba(88,99,107,.26)", 0.7],
      [threads, "rgba(103,112,119,.32)", 0.48],
      [outline, "rgba(58,65,71,.51)", 0.9],
    ] as const) {
      faint.strokeStyle = colour;
      faint.lineWidth = width;
      faint.stroke(path);
    }
  }

  /** Lays the woven flag down: printed up to the car, pencil after it, with a fold travelling under the car. */
  private lay(u: number, unrolled: number) {
    const { ctx, canvas, paper, pencil } = this;
    if (!paper || !pencil) return;
    const bw = canvas.width;
    const bh = canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, bw, bh);
    const moving = this.manual || this.phase !== "rest";
    const at = this.phase === "intro" ? unrolled : u;
    const future = moving && at < 0.99995;
    const fold = this.still.matches ? 0 : (this.split ? 0.025 : 0.058) * bh * ease(Math.min(at, 1 - at) * 10);
    if (!moving || (!future && fold < 0.25)) {
      ctx.drawImage(paper, 0, 0);
      ctx.restore();
      return;
    }
    const cut = clamp(Math.round((this.x0 + this.span * at) * this.dpr), 0, bw);
    const radius = Math.max(15, Math.round(this.span * this.dpr * (this.mobile ? 0.23 : 0.137)));
    const strip = (from: HTMLCanvasElement, l: number, r: number, dy: number) => {
      if (r > l) ctx.drawImage(from, l, 0, r - l, bh, l, dy, r - l, bh);
    };
    const l = Math.max(0, cut - radius);
    const r = Math.min(bw, cut + radius);
    const after = future ? pencil : paper;
    strip(paper, 0, l, 0);
    strip(after, r, bw, 0);
    if (fold < 0.2) {
      strip(paper, l, cut, 0);
      strip(after, cut, r, 0);
    } else {
      const step = Math.max(1, Math.round(this.dpr * 1.25));
      for (let x = l; x < r; ) {
        let next = Math.min(r, x + step);
        if (x < cut && next > cut) next = cut;
        const z = ((x + next) * 0.5 - cut) / radius;
        strip(x < cut ? paper : after, x, next, fold * Math.pow(Math.max(0, 1 - z * z), 2) * Math.sin(z * 5.4));
        x = next;
      }
    }
    ctx.restore();
  }

  // ── The lines, the car and the words on the picture ────────────────────────

  private stroke(path: Path2D, width: number, colour: string) {
    this.ctx.lineWidth = width;
    this.ctx.strokeStyle = colour;
    this.ctx.stroke(path);
  }
  private dot(p: Point, r: number, fill: string, edge?: string, width = 0) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (edge && width) {
      ctx.lineWidth = width;
      ctx.strokeStyle = edge;
      ctx.stroke();
    }
  }
  private upTo(x: number, paint: () => void) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, clamp(x, 0, this.W), this.H);
    ctx.clip();
    paint();
    ctx.restore();
  }
  private driven(path: Path2D) {
    const { thread, mobile } = this;
    this.stroke(path, thread + (mobile ? 6.5 : 10.4), "#F5F7F6");
    this.stroke(path, thread + (mobile ? 3.8 : 6.2), INK);
    this.stroke(path, thread, this.colour);
  }
  private ahead(path: Path2D) {
    const { thread, mobile } = this;
    this.stroke(path, thread + (mobile ? 5.5 : 8.5), "rgba(245,247,246,.93)");
    this.stroke(path, thread + (mobile ? 2 : 3.5), "#7C858C");
    this.stroke(path, thread * 0.68, "#E6EAEA");
  }
  private rival(path: Path2D, strong: boolean) {
    const { ctx, thread, mobile } = this;
    this.stroke(path, thread + (mobile ? 4.5 : 7.5), "#F3F5F4");
    this.stroke(path, thread + (mobile ? 1 : 2.5), strong ? INK : "#7D858A");
    ctx.save();
    ctx.setLineDash(mobile ? [4, 4] : [8, 7]);
    this.stroke(path, Math.max(1.6, thread * 0.36), "#F2F4F3");
    ctx.restore();
  }

  /** Cuts the flag open between the two lines. */
  private open(spread: number) {
    const { ctx, H, W, offsets, points } = this;
    const mid = H * 0.5;
    const at = (i: number) => Math.abs(offsets[i]) * spread;
    const hole = new Path2D();
    hole.moveTo(0, mid - at(0));
    for (let i = 0; i <= points; i++) hole.lineTo(this.x0 + (this.span * i) / points, mid - at(i));
    hole.lineTo(W, mid - at(points));
    hole.lineTo(W, mid + at(points));
    for (let i = points; i >= 0; i--) hole.lineTo(this.x0 + (this.span * i) / points, mid + at(i));
    hole.lineTo(0, mid + at(0));
    hole.closePath();
    ctx.fillStyle = CHALK;
    ctx.fill(hole);
  }

  private pin(m: { lap: number; el: HTMLElement; x: number; y: number }) {
    if (m.el.hidden) return;
    const y = this.offsetAt(m.lap);
    const path = new Path2D();
    path.moveTo(m.x, m.y + 28);
    path.lineTo(m.x, y - this.thread * 0.62);
    this.stroke(path, 3.7, "rgba(239,242,241,.92)");
    this.stroke(path, 1.1, INK);
    this.dot({ x: m.x, y }, this.thread * 0.63, INK, "#F5F6F5", 1.75);
    this.dot({ x: m.x, y }, this.thread * 0.29, this.colour);
  }

  private seam(p: Point) {
    if (p.x <= this.x0 + 1 || p.x >= this.x1 - 1) return;
    const { ctx, H, mobile } = this;
    const base = H * this.edge("bottom", (p.x - this.x0) / this.span);
    const top = mobile ? 47 : 51;
    const bottom = Math.min(H - 12, base + (mobile ? 10 : 22));
    const path = new Path2D();
    path.moveTo(p.x, top);
    path.lineTo(p.x, bottom);
    this.stroke(path, mobile ? 2.8 : 3.9, "rgba(242,245,244,.88)");
    ctx.save();
    ctx.setLineDash(mobile ? [2.5, 3.5] : [4, 4]);
    this.stroke(path, mobile ? 1 : 1.25, "rgba(21,23,27,.9)");
    ctx.restore();
    const r = mobile ? 2.2 : 3;
    this.dot({ x: p.x, y: top }, r, INK, CHALK, 1);
    this.dot({ x: p.x, y: bottom }, r, INK, CHALK, 1);
  }

  /** The measuring arrow between the two lines, at the car. */
  private measureArrow(a: Point, b: Point) {
    const { mobile } = this;
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    const inset = mobile ? 14 : 25;
    if (bottom - top < 2 * inset + 9) return;
    const y1 = top + inset;
    const y2 = bottom - inset;
    const wing = mobile ? 3.2 : 4.5;
    const p = new Path2D();
    p.moveTo(a.x, y1);
    p.lineTo(a.x, y2);
    p.moveTo(a.x - wing, y1 + wing);
    p.lineTo(a.x, y1);
    p.lineTo(a.x + wing, y1 + wing);
    p.moveTo(a.x - wing, y2 - wing);
    p.lineTo(a.x, y2);
    p.lineTo(a.x + wing, y2 - wing);
    this.stroke(p, mobile ? 1.1 : 1.45, INK);
  }

  private nameThreads(spread: number, a: Point, b: Point) {
    const elA = this.parts["name-a"];
    const elB = this.parts["name-b"];
    const at = this.names;
    if (!this.split || !at || spread < 0.9) {
      elA.hidden = elB.hidden = true;
      return;
    }
    const { H, carWidth, mobile } = this;
    const away = Math.max(mobile ? 11 : 17, at.d * spread * 0.51);
    const ya = H * 0.5 + at.sign * away;
    const yb = H * 0.5 - at.sign * away;
    const near = Math.abs(a.x - at.x) < at.width * 0.54 + carWidth * 0.38;
    elA.hidden = near && Math.abs(a.y - ya) < carWidth * 0.32;
    elB.hidden = (near && Math.abs(a.y - yb) < carWidth * 0.32) || (Math.abs(b.x - at.x) < at.width * 0.52 && Math.abs(b.y - yb) < 12);
    elA.style.left = elB.style.left = `${at.x}px`;
    elA.style.top = `${ya}px`;
    elB.style.top = `${yb}px`;
  }

  private place(p: Point, spread: number) {
    const w = this.mobile ? 0.53 : 0.38;
    const before = this.pointAt(Math.max(this.low, this.playhead - w), "A", spread);
    const after = this.pointAt(Math.min(this.high, this.playhead + w), "A", spread);
    const angle = clamp(Math.atan2(after.y - before.y, after.x - before.x), -1.32, 1.32);
    this.parts.car.style.transform = `translate3d(${p.x}px,${p.y}px,0) translate(-50%,-50%) rotate(${angle}rad)`;
  }

  private render(unrolled: number, spread: number) {
    if (!this.W) return;
    if (!this.lineA) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (this.pencil) this.ctx.drawImage(this.pencil, 0, 0);
      return;
    }
    const { ctx, low, high, thread, mobile, W } = this;
    const u = clamp((this.playhead - low) / (high - low), 0, 1);
    const exploring = this.manual || this.phase === "answer";
    this.lay(u, unrolled);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const a = this.pointAt(this.playhead, "A", spread);
    const b = this.split ? this.pointAt(this.playhead, "B", spread) : null;
    const lineA = spread === 1 ? this.lineA : this.line("A", spread);
    const lineB = b ? (spread === 1 ? this.lineB : this.line("B", spread)) : null;
    if (b) {
      this.open(spread);
      if (!(this.names && Math.abs(a.x - this.names.x) < this.names.width * 0.6)) this.measureArrow(a, b);
    } else if (exploring) this.seam(a);
    if (lineB) {
      this.rival(lineB, false);
      this.upTo(a.x, () => this.rival(lineB, true));
    }
    if (u < 0.99995) {
      this.ahead(lineA);
      this.upTo(a.x, () => this.driven(lineA));
    } else this.driven(lineA);
    if (!b && !exploring && this.phase !== "intro") this.marks.forEach((m) => this.pin(m));
    if (u > 0.002) {
      const start = this.pointAt(low, "A", spread);
      this.dot(start, thread * 1.03 + 1.3, INK, "#F4F6F5", mobile ? 1.6 : 2.5);
      this.dot(start, thread * 0.53, this.colour);
    }
    if (u < 0.997) {
      const end = this.pointAt(high, "A", spread);
      this.dot(end, thread * 0.75 + 1, CHALK, INK, mobile ? 1.5 : 2);
      this.dot(end, thread * 0.28, INK);
    }
    if (b && Math.abs(b.y - a.y) > (mobile ? 14 : 25)) {
      this.dot(b, thread * 0.8 + 1, INK, "#F4F6F5", mobile ? 1.5 : 2.5);
      this.dot(b, thread * 0.31, CHALK);
    }
    this.nameThreads(spread, a, b ?? a);
    this.place(a, spread);
    if (exploring && !b) {
      const half = mobile ? 99 : 132;
      const x = clamp(a.x, Math.min(half, W / 2), Math.max(W - half, W / 2));
      this.parts.reading.style.transform = `translate3d(${x}px,0,0) translateX(-50%)`;
    }
    this.read();
  }

  private read() {
    const { a, b, parts, race, star } = this;
    const n = clamp(Math.floor(this.playhead + 1e-7), this.low, this.high);
    const exploring = this.manual || this.phase === "answer";
    const token = [n, exploring, this.phase, a.code, b?.code].join("/");
    if (token === this.shown) return;
    this.shown = token;
    star.classList.toggle("exploring", exploring);
    star.classList.toggle("entering", this.phase === "intro");
    parts.reading.hidden = !exploring && !b;
    parts["reading-lap"].textContent = n === 0 ? "Start" : `Lap ${n}`;
    const pause = pauseAt(race, n, a, ...(b ? [b] : []));
    const red = pause?.kind === "red" ? (pause.inferred ? "Race stopped" : n === pause.to && n > pause.from ? "Restart" : "Red flag") : null;
    let spoken: string;
    if (b) {
      const d = between(a, b, n);
      const back = d === null ? null : d > 0 ? a : b;
      const front = back === a ? b : a;
      parts["reading-value"].textContent = back === null ? (red ?? "") : d === 0 ? "Level" : back.last;
      parts["reading-amount"].textContent = d === null || d === 0 ? "" : `+${Math.abs(d).toFixed(3)} s`;
      spoken = back === null ? `Lap ${n}. ${red ?? "No gap"}.` : `Lap ${n}. ${back.last} was ${Math.abs(d as number).toFixed(3)} seconds behind ${front.last}.`;
    } else {
      const places = linePlaces(a);
      const g = a.gaps[n];
      const amount =
        n === 0 ? (a.fromPits ? "" : "On the grid")
        : a.out && n === a.laps ? "Out"
        : a.disqualified && n === a.laps ? "Disqualified"
        : red ?? (g !== null && g > 0 ? `+${g.toFixed(3)} s` : places[n] !== 1 ? "" : n === race.laps && a.finish === 1 ? "Winner" : "Leading");
      const start = n === 0 ? startPlace(a) : places[n];
      const place = start === null ? "in the pit lane" : ordinal(start);
      parts["reading-value"].textContent = start === null ? "Pit lane" : place;
      parts["reading-amount"].textContent = amount;
      spoken = `${n === 0 ? "Start" : `Lap ${n} of ${race.laps}`}. ${a.last} was ${place}${g !== null && g > 0 && !red ? `, ${g.toFixed(3)} seconds behind the leader` : red ? `. ${red}` : ""}.`;
    }
    if (!race.ends) {
      star.setAttribute("aria-valuenow", String(n));
      star.setAttribute("aria-valuetext", spoken);
    }
    this.options.onLap?.(n, exploring);
  }

  // ── Time and the hand ──────────────────────────────────────────────────────

  private stop() {
    if (this.phase !== "rest") this.options.onSettled?.();
    this.phase = "rest";
    this.phaseStart = null;
  }

  private draw() {
    if (!this.frameId) this.frameId = requestAnimationFrame((now) => this.frame(now));
  }

  private frame(now: number) {
    this.frameId = 0;
    let unrolled = 1;
    let spread = 1;
    if (this.phase !== "rest") {
      this.phaseStart ??= now;
      const t = now - this.phaseStart;
      if (this.phase === "intro") {
        // The cloth unrolls, the car drives its line, and a split flag parts behind it
        unrolled = ease(t / 1300);
        spread = this.split ? ease((t - 750) / 1250) : 1;
        this.playhead = mix(this.low, this.high, ease((t - 390) / 1510));
        if (t >= (this.split ? 2000 : 1900)) {
          this.playhead = this.high;
          this.stop();
        }
      } else {
        const opening = this.split ? 1250 : 0;
        const stops = this.view.kind === "drive" && this.view.stop !== undefined;
        const length = this.split ? clamp((this.high - this.low) * 400, 7200, 15900) : stops ? 2600 : 15900;
        spread = this.split ? ease(t / opening) : 1;
        const travel = clamp((t - opening) / length, 0, 1);
        this.playhead = mix(this.low, this.end(), travel);
        if (travel >= 1) {
          this.manual = this.split || stops;
          this.stop();
        }
      }
    }
    this.render(unrolled, spread);
    if (this.phase !== "rest") this.draw();
  }

  private seekX(clientX: number) {
    this.seek(mix(this.low, this.high, clamp((clientX - this.left - this.x0) / this.span, 0, 1)));
  }

  private listen() {
    const { star } = this;
    const on = <K extends keyof HTMLElementEventMap>(type: K, run: (e: HTMLElementEventMap[K]) => void) =>
      star.addEventListener(type, run, { signal: this.off.signal });
    on("pointerdown", (e) => {
      if (this.fixed || !e.isPrimary || e.button !== 0) return;
      const touch = e.pointerType === "touch";
      this.left = star.getBoundingClientRect().left;
      this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, drag: !touch, upDown: false };
      if (!touch) {
        star.focus({ preventScroll: true });
        this.seekX(e.clientX);
      }
      try {
        star.setPointerCapture(e.pointerId);
      } catch {
        // A pointer that's already gone can't be captured; its moves still arrive while it's over the flag
      }
    });
    on("pointermove", (e) => {
      const p = this.pointer;
      if (p && p.id === e.pointerId) {
        if (p.upDown) return;
        if (!p.drag) {
          const dx = Math.abs(e.clientX - p.x);
          const dy = Math.abs(e.clientY - p.y);
          if (dy > 5 && dy > dx) {
            p.upDown = true;
            return;
          }
          if (dx < 3) return;
          p.drag = true;
        }
        this.seekX(e.clientX);
      } else if (!p && e.pointerType === "mouse" && e.buttons === 0 && (e.movementX || e.movementY)) this.seekX(e.clientX);
    });
    on("pointerup", (e) => {
      if (this.pointer?.id !== e.pointerId) return;
      if (!this.pointer.upDown) this.seekX(e.clientX);
      this.pointer = null;
    });
    for (const type of ["pointercancel", "lostpointercapture"] as const)
      on(type, (e) => {
        if (this.pointer?.id === e.pointerId) this.pointer = null;
      });
    on("keydown", (e) => {
      if (e.target === star && this.key(e)) e.preventDefault();
    });
    this.still.addEventListener(
      "change",
      () => {
        if (this.still.matches && this.phase !== "rest") {
          this.manual = this.phase === "answer" && (this.split || this.end() < this.high);
          this.playhead = this.end();
          this.stop();
        }
        this.shown = "";
        this.draw();
      },
      { signal: this.off.signal },
    );
  }
}

function sized(canvas: HTMLCanvasElement, w: number, h: number, dpr: number): CanvasRenderingContext2D {
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const c = canvas.getContext("2d") as CanvasRenderingContext2D;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.lineCap = "round";
  c.lineJoin = "round";
  return c;
}

function node(tag: string, text: string) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function writePlace(el: HTMLElement, place: number | null) {
  if (place === null) return el.replaceChildren("Pit");
  const text = ordinal(place);
  el.replaceChildren(String(place), node("sup", text.slice(String(place).length)));
}
