/** Where the two drivers' names stand on a split flag. The flag's canvas (flag.ts) places them by these. */
import { mix, type Point } from "./cloth";

/** A split flag of one size: its picture, where its lines run, and how wide the car on them is. */
export interface SplitFlag {
  W: number;
  H: number;
  x0: number;
  span: number;
  carWidth: number;
  mobile: boolean;
}

/** Both names' place inside the split: the middle of a stretch, how deep it is there, and which side the first car's on. */
export interface NameSpot {
  x: number;
  d: number;
  sign: number;
  width: number;
}

/** How far down each name stands, the first car's and then the second's, with the flag this far open. */
export function nameHeights({ d, sign }: NameSpot, { H, mobile }: SplitFlag, spread: number): [number, number] {
  const away = Math.max(mobile ? 11 : 17, d * spread * 0.51);
  return [H * 0.5 + sign * away, H * 0.5 - sign * away];
}

/** Whether the car, or the second car's dot, is over each name. */
export function namesCovered(spot: NameSpot, flag: SplitFlag, spread: number, a: Point, b: Point): [boolean, boolean] {
  const { carWidth } = flag;
  const [ya, yb] = nameHeights(spot, flag, spread);
  const near = Math.abs(a.x - spot.x) < spot.width * 0.54 + carWidth * 0.38;
  return [
    near && Math.abs(a.y - ya) < carWidth * 0.32,
    (near && Math.abs(a.y - yb) < carWidth * 0.32) || (Math.abs(b.x - spot.x) < spot.width * 0.52 && Math.abs(b.y - yb) < 12),
  ];
}

/**
 * Where both names fit inside the split: the widest stretch, a little away from the ends. Null when there's no such
 * stretch, or when the car parked at the end would hide one of them: then both go in the key under the flag.
 *
 * @param longest The letters in the longer name
 * @param offsetAt How far the first car's line is from the flag's middle at x
 */
export function nameSpot(flag: SplitFlag, longest: number, offsetAt: (x: number) => number): NameSpot | null {
  const { W, x0, span, mobile } = flag;
  const x1 = x0 + span;
  const letter = mobile ? 6.6 : W < 1120 ? 7.8 : 9.4;
  const width = Math.max(mobile ? 76 : W < 1120 ? 100 : 126, 40 + longest * letter);
  const half = width / 2;
  const clear = mobile ? 5 : 15;
  const first = x0 + half + clear;
  const last = x1 - half - clear;
  if (last <= first) return null;
  let best = -1;
  let spot: NameSpot | null = null;
  for (let k = 0; k <= 160; k++) {
    const x = mix(first, last, k / 160);
    const sign = offsetAt(x) < 0 ? -1 : 1;
    let d = Infinity;
    for (let j = 0; j <= 12; j++) d = Math.min(d, offsetAt(x - half + (width * j) / 12) * sign);
    const score = d + Math.min(x - x0, x1 - x, span * 0.16) * 0.027;
    if (score > best) {
      best = score;
      spot = { x, d, sign, width };
    }
  }
  if (!spot || spot.d <= (mobile ? 23 : 35)) return null;
  const end = offsetAt(x1);
  const parked = namesCovered(spot, flag, 1, { x: x1, y: flag.H * 0.5 + end }, { x: x1, y: flag.H * 0.5 - end });
  return parked.some(Boolean) ? null : spot;
}
