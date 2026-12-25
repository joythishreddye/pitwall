/**
 * The race page's flag as numbers: its cloth, and where a race's line runs across it. The page's canvas (flag.ts) and a
 * shared link's still picture (components/race/flag-picture.tsx) both draw from these.
 */
import { between, type Car, type RaceLaps } from "./laps";
import type { View } from "./story";

export interface Point {
  x: number;
  y: number;
}

/** A flag of one size: H is the picture's height, and climb how much the cloth climbs at each end (1 is CLIMB, 0 LEVEL). */
export interface Shape {
  H: number;
  x0: number;
  span: number;
  skew: number;
  mobile: boolean;
  split: boolean;
  climb: [number, number];
}

/** Points on a line for each lap */
export const SAMPLES = 20;
const PI = Math.PI;

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => {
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

/** How wide the car, the line and the cloth's margins are on a picture of this size. */
export function sizesOf(W: number, H: number, mobile: boolean) {
  const carWidth = mobile ? clamp(W * 0.155, 48, 70) : clamp(W * 0.069, 72, 129);
  const margin = mobile ? Math.max(carWidth * 0.51, 25) : clamp(Math.max(W * 0.065, carWidth * 0.5 + 49), 84, 127);
  return {
    carWidth,
    x0: margin,
    span: Math.max(1, W - 2 * margin),
    skew: mobile ? Math.min(W * 0.083, H * 0.09) : Math.min(H * 0.18, W * 0.067),
    thread: mobile ? clamp(W * 0.0135, 4.4, 6.2) : clamp(W * 0.0059, 6.2, 10.8),
  };
}

/** The place's share of the picture's height, 1st at the top; the front places get the most room. */
function depth(place: number, lowest: number) {
  const t = clamp((place - 1) / (lowest - 1), 0, 1);
  return 0.62 * t + 0.38 * Math.sqrt(t);
}

/**
 * The line across the flag, SAMPLES points a lap: how far down each one is, or on a split flag, how far from the middle.
 * With it, how much the cloth climbs to carry the line.
 */
export function courseOf(race: RaceLaps, view: View, H: number, mobile: boolean): { offsets: number[]; climb: [number, number] } {
  const { from: low, to: high } = view;
  const drawn = (values: number[], y: (v: number) => number) =>
    Array.from({ length: (high - low) * SAMPLES + 1 }, (_, i) => y(through(values, i / SAMPLES)));
  if (view.kind === "gap") {
    const [a, b] = view.drivers.map((code) => race.by[code]);
    const values = filled(Array.from({ length: high - low + 1 }, (_, i) => between(a, b, low + i)));
    const most = Math.max(0.5, ...values.map(Math.abs));
    return { climb: [0, 0], offsets: drawn(values, (v) => (H * (mobile ? 0.213 : 0.225) * v) / most) };
  }
  const values = linePlaces(race.by[view.driver]).slice(low, high + 1);
  const lowest = Math.max(6, ...values);
  const climb: [number, number] = [depth(values[0], lowest), 1 - depth(values[values.length - 1], lowest)];
  if (climb[0] > 0.97) climb[0] = 1;
  // On the level cloth the top place sits a little lower, so a car that led all day still drives on the flag
  const top = mix(mobile ? 0.29 : 0.272, mobile ? 0.226 : 0.194, Math.min(...climb));
  return { climb, offsets: drawn(values, (v) => H * mix(top, mobile ? 0.772 : 0.792, depth(v, lowest))) };
}

/** The height of the cloth's top or bottom edge, t of the way across, as a share of the picture's. */
export function edgeAt({ mobile, split, climb: [left, right] }: Shape, which: "top" | "bottom", t: number) {
  const [climb, level] = which === "top" ? [mobile ? PHONE_TOP : CLIMB_TOP, LEVEL_TOP] : [mobile ? PHONE_BOTTOM : CLIMB_BOTTOM, LEVEL_BOTTOM];
  if (split) return curve(level, t);
  // Under one car's line the level cloth lies a little lower and flatter, clear of the words above it
  const flat = which === "top" ? 0.1 + 0.6 * curve(level, t) : curve(level, t);
  return mix(flat, curve(climb, t), mix(left, right, ease(t)));
}

/** The point on the cloth u of the way along it and v of the way down. */
export function clothAt(shape: Shape, u: number, v: number): Point {
  const { H, x0, span, skew, mobile, split, climb } = shape;
  const t = clamp(u, 0, 1);
  const bow = Math.sin(PI * v);
  const tilt = 0.74 + 0.26 * Math.cos(2 * PI * t);
  const w = split ? 0 : mix(climb[0], climb[1], ease(t));
  const pivot = mix(0.5, 0.82 - 0.7 * t, w);
  return {
    x:
      x0 +
      span * t +
      skew * (pivot - v) * tilt +
      skew * 0.2 * bow * Math.sin(4 * PI * t - 0.3) +
      span * (mobile ? 0.006 : 0.012) * Math.sin(4 * PI * t),
    y:
      H *
      (mix(edgeAt(shape, "top", t), edgeAt(shape, "bottom", t), v) +
        bow * (0.018 * Math.sin(2 * PI * t - 0.7) + 0.008 * Math.sin(6 * PI * t + 0.35))),
  };
}
