/** The air round the car: one line a driver, from his name over or under the car and out the other side. */
import type { Room } from "@/lib/hooks/use-room";

/** How the picture is laid out: a phone's, a tablet's, or with the names down both sides. */
export type Layout = "phone" | "tablet" | "wide";
export const layoutOf = (window: number): Layout => (window < 760 ? "phone" : window <= 1000 ? "tablet" : "wide");

/** The car as it was drawn: 1200 by 300, facing left */
export const CAR = { width: 1200, height: 300, front: { x: 244, y: 205, scale: 0.91 }, back: { x: 996, y: 198, scale: 0.987 } };
const TYRE = 92;

export interface Air {
  width: number;
  height: number;
  /** The car's place: its nose to the right, the way the season runs */
  car: string;
  /** How far the page moves for one turn of the front wheel, in px */
  around: number;
  lines: Line[];
}

/** One driver's line, and the dot where it meets his name */
export interface Line {
  d: string;
  left: boolean;
  x: number;
  y: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How many of the names stand at the left: the first half of the table. */
export const leftOf = (drivers: number) => Math.ceil(drivers / 2);

/** The picture for this many drivers in this much room. */
export function airOf(drivers: number, { width: W, height: H, window }: Room): Air {
  const layout = layoutOf(window);
  const wide = layout === "wide";
  const long = Math.min(W * { phone: 0.872, tablet: 0.84, wide: 0.782 }[layout], H * 3.07);
  const start = (W - long) / 2 + { phone: 3, tablet: 10, wide: 34 }[layout];
  const S = long / CAR.width;
  const top = H * 0.5 - long * 0.125;
  const f = (v: number) => v.toFixed(2);
  const curve = (...v: number[]) => `C${f(v[0])} ${f(v[1])} ${f(v[2])} ${f(v[3])} ${f(v[4])} ${f(v[5])}`;
  // A place along the car, from its nose: it was drawn facing the other way
  const x = (u: number) => start + (CAR.width - u) * S;
  const half = leftOf(drivers);
  const edge = Math.max(6, H * 0.025);
  const [inset, out] = wide ? [6, 10] : [3, 2];

  const lines = Array.from({ length: drivers }, (_, slot): Line => {
    const left = slot < half;
    const many = left ? half : drivers - half;
    const i = left ? slot : slot - half;
    // From the outermost line to the one closest to the car
    const t = many === 1 ? 0.5 : i / (many - 1);
    const y = ((i + 0.5) * H) / many;
    if (left) {
      const wing = mix(H * 0.086, top + 3 * S, t);
      const engine = mix(H * 0.117, top + 27 * S, t);
      const halo = mix(H * 0.036, top - 6 * S, t);
      const front = mix(H * 0.112, top + 84 * S, t);
      const nose = mix(H * 0.15, top + 166 * S, t);
      const end = mix(wide ? 4 : 2.5, edge, t);
      const right = W - (W - start - long) * 0.72;
      return {
        d:
          `M${f(inset)} ${f(y)}` +
          curve(start * 0.6, y, start * 0.4, wing, x(1165), wing) +
          curve(x(1090), wing, x(1064), engine, x(964), engine) +
          curve(x(816), engine, x(783), halo, x(606), halo) +
          curve(x(412), halo, x(372), front, x(237), front) +
          curve(x(150), front, x(140), nose, x(66), nose) +
          curve(x(-40), nose, right, end, W - out, end),
        left,
        x: inset,
        y,
      };
    }
    const entry = mix(H - edge, H - (wide ? 4 : 2.5), t);
    const back = mix(top + 308 * S, H * 0.967, t);
    const floor = mix(top + 323 * S, H * 0.897, t);
    const front = mix(top + 309 * S, H * 0.96, t);
    const lip = mix(top + 300 * S, H * 0.93, t);
    const rest = W - start - long;
    return {
      d:
        `M${f(out)} ${f(entry)}` +
        curve(start * 0.8, entry, x(1180), back, x(989), back) +
        curve(x(840), back, x(790), floor, x(601), floor) +
        curve(x(449), floor, x(384), front, x(242), front) +
        curve(x(130), front, x(90), lip, x(20), lip) +
        curve(W - rest * 0.42, lip, W - rest * 0.62, y, W - inset, y),
      left,
      x: W - inset,
      y,
    };
  });
  return {
    width: W,
    height: H,
    car: `translate(${f(start + long)} ${f(top)}) scale(${(-S).toFixed(6)} ${S.toFixed(6)})`,
    around: 2 * Math.PI * TYRE * CAR.front.scale * S,
    lines,
  };
}
