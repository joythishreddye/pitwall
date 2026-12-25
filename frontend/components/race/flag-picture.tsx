import { clamp, clothAt, courseOf, mix, SAMPLES, sizesOf, type Point, type Shape } from "@/lib/race/cloth";
import type { RaceLaps } from "@/lib/race/laps";
import type { View } from "@/lib/race/story";
import { CAR_PARTS } from "./cars";

const CHALK = "#E6E8E8";
const INK = "#15171B";
const ROWS = 6;
/** The cloth's light and dark along its folds, as the page's canvas paints them */
const PAPER = "0 #D1D6D8,.09 #EFF1F0,.19 #F6F7F5,.277 #D1D6D8,.34 #E4E8E8,.445 #F7F8F6,.543 #E2E5E6,.615 #CBD1D4,.715 #EFF1F1,.813 #F8F9F7,.902 #D9DDDE,1 #E6E9E8";
const PRINT = "0 #181C21,.085 #33383E,.175 #535A60,.277 #191C20,.345 #2F3439,.435 #4D5359,.535 #383E43,.615 #171B20,.71 #373D43,.803 #50565C,.896 #20252A,1 #373D43";

const line = (points: Point[]) => `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}`;
const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);

/**
 * A race on the flag as one still drawing, for a shared link's picture. It's the page's cloth, line and car
 * (lib/race/cloth.ts) with a thicker line and none of the finest threads, since a card is seen small. With it, how far
 * down the line starts and ends, and where a split flag is widest, for the words on it.
 */
export function flagPicture({ race, view, colour, width: W, height: H }: { race: RaceLaps; view: View; colour: string; width: number; height: number }) {
  const split = view.kind === "gap";
  const { offsets, climb } = courseOf(race, view, H, false);
  const shape: Shape = { ...sizesOf(W, H, false), x0: LEFT, span: W - LEFT - RIGHT, H, mobile: false, split, climb };
  const at = (u: number, v: number) => clothAt(shape, u, v);
  const cols = clamp(2 * Math.round(shape.span / (H * 0.225)), 14, 28);
  const across = steps(cols * 8);
  const patch = (u0: number, u1: number, v0: number, v1: number, n: number) =>
    `${line([
      ...steps(n).map((t) => at(mix(u0, u1, t), v0)),
      ...steps(4).map((t) => at(u1, mix(v0, v1, t))),
      ...steps(n).map((t) => at(mix(u1, u0, t), v1)),
      ...steps(4).map((t) => at(u0, mix(v1, v0, t))),
    ])}Z`;
  const checks = Array.from({ length: cols * ROWS }, (_, k) => [k % cols, Math.floor(k / cols)])
    .filter(([i, j]) => (i + j) % 2 === 0)
    .map(([i, j]) => patch(i / cols, (i + 1) / cols, j / ROWS, (j + 1) / ROWS, 8));
  const outline = patch(0, 1, 0, 1, cols * 8);
  const rings = [5, 3, 1].map((j) => {
    const pad = j * 0.0105;
    const out = (p: Point, u: number) => ({ x: p.x + j * 4.4 * (2 * u - 1), y: p.y });
    return `${line([...across.map((u) => out(at(u, -pad), u)), ...[...across].reverse().map((u) => out(at(u, 1 + pad), u))])}Z`;
  });

  // The cars' lines: one place by lap, or the two halves of the gap between two cars
  const mid = H / 2;
  const x = (i: number) => shape.x0 + (shape.span * i) / (offsets.length - 1);
  const run = (sign: 1 | -1) => offsets.map((d, i): Point => ({ x: x(i), y: split ? mid + sign * d : d }));
  const first = run(1);
  const other = run(-1);
  const top = offsets.map((d, i) => ({ x: x(i), y: mid - Math.abs(d) }));
  const foot = offsets.map((d, i) => ({ x: x(i), y: mid + Math.abs(d) }));
  const [start, end] = [first[0], first[first.length - 1]];
  const back = first[Math.max(0, first.length - 1 - Math.round(SAMPLES * 0.38))];
  const turn = clamp(Math.atan2(end.y - back.y, end.x - back.x), -1.32, 1.32) * (180 / Math.PI);
  const cable = { fill: "none", strokeLinejoin: "round", strokeLinecap: "round" } as const;
  const picture = (
    <svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ color: colour }}>
      <defs>
        {[["paper", PAPER], ["print", PRINT]].map(([id, stops]) => (
          <linearGradient key={id} id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
            {stops.split(",").map((s) => (
              <stop key={s} offset={s.split(" ")[0]} stopColor={s.split(" ")[1]} />
            ))}
          </linearGradient>
        ))}
        {CAR_PARTS}
      </defs>
      {rings.map((d) => (
        <path key={d.length + d.slice(0, 12)} d={d} fill="none" stroke="#A9B0B5" strokeWidth="1.1" />
      ))}
      <path d={outline} fill="url(#paper)" />
      <path d={checks.join("")} fill="url(#print)" />
      <path d={outline} fill="none" stroke="#20262C" strokeWidth="1.6" />
      {split ? <path d={`M0 ${mid}L${line([...top, { x: W, y: mid }, ...foot.reverse()]).slice(1)}Z`} fill={CHALK} /> : null}
      {split ? <path d={line(other)} {...cable} stroke="#F3F5F4" strokeWidth={THREAD + 9} /> : null}
      {split ? <path d={line(other)} {...cable} stroke={INK} strokeWidth={THREAD + 2} /> : null}
      {split ? <path d={line(other)} {...cable} stroke="#F2F4F3" strokeWidth={THREAD * 0.36} strokeDasharray="10 9" /> : null}
      <path d={line(first)} {...cable} stroke="#F5F7F6" strokeWidth={THREAD + 12} />
      <path d={line(first)} {...cable} stroke={INK} strokeWidth={THREAD + 7} />
      <path d={line(first)} {...cable} stroke={colour} strokeWidth={THREAD} />
      <circle cx={start.x} cy={start.y} r={THREAD + 2} fill={INK} stroke="#F4F6F5" strokeWidth="3" />
      <circle cx={start.x} cy={start.y} r={THREAD * 0.53} fill={colour} />
      <g transform={`translate(${end.x} ${end.y}) rotate(${turn}) scale(${CAR / 208})`}>
        <use href="#car-art" />
      </g>
    </svg>
  );
  return { picture, start: start.y, end: end.y, wide: split ? widest(first, mid) : null };
}

/** The middle of the widest stretch a name fits in, and how far each car's line is from the flag's middle there. */
function widest(run: Point[], mid: number) {
  const half = Math.round(run.length * 0.12);
  let best = { x: 0, y: 0 };
  for (let i = half; i < run.length - 1.6 * half; i++) {
    const ys = run.slice(i - half, i + half).map((p) => p.y - mid);
    const near = ys.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    if (ys.every((y) => y * near > 0) && Math.abs(near) > Math.abs(best.y)) best = { x: run[i].x, y: near };
  }
  return best;
}

/** Room at each side for the start's and the finish's numbers; the car's nose stands past the finish */
export const LEFT = 132;
export const RIGHT = 188;
const THREAD = 12;
const CAR = 138;
