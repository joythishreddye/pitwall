/**
 * The season as one line: the lead, passed from driver to driver through every race. It loops once for each change of
 * leader, runs left to right and then right to left like a track that turns back at each side, and a lap has its own place
 * on it. Only the geometry is here; drawing.ts paints it and follows the hand.
 */
import type { Spell } from "./lines";

/** What the line needs of a race: its laps and who led them, or null when that isn't known (the line runs straight). */
export interface StrandRace {
  round: number;
  laps: number;
  led: Spell[] | null;
}

/** A point of the line, and how far the outermost thread lies from it, across and down */
export type Point = readonly [x: number, y: number, dx: number, dy: number];
export type Curve = readonly [Point, Point, Point, Point];

export interface Place {
  x: number;
  y: number;
  /** Which way the line runs there, in radians */
  angle: number;
}

/** A stretch of the line driven in one go: one spell in front, or a turn between two rows. */
export interface Piece {
  curves: Curve[];
  spell: Spell | null;
  length: number;
  /** Where the spell lies in its race, 0 to 1 across the race's width */
  from: number;
  to: number;
  samples: { x: number; y: number; s: number; z: number }[];
}

export interface Row {
  index: number;
  /** Its top and the height of its line, in px */
  top: number;
  middle: number;
  /** Its races: the first one's index, and how many */
  first: number;
  count: number;
  /** 1 when it reads left to right, -1 right to left */
  dir: 1 | -1;
  /** The width of one race */
  cell: number;
}

/** One race's stretch of the line. */
export interface Stretch {
  index: number;
  row: Row;
  /** Where the race starts on its row, in px */
  x0: number;
  start: Point;
  end: Point;
  pieces: Piece[];
}

export interface Turn {
  row: Row;
  next: Row;
  x: number;
  middle: number;
  piece: Piece;
}

export interface Strand {
  W: number;
  H: number;
  phone: boolean;
  rows: Row[];
  races: Stretch[];
  turns: Turn[];
  /** The line's way in before the first race and its way out after the last */
  into: Piece;
  out: Piece;
  /** Every piece in the order it's driven, with its race, or null for a turn and the ends */
  order: { piece: Piece; race: number | null; row: number }[];
  rowHeight: number;
  /** From the side to where the races start, and how far a turn bulges */
  edge: number;
  bulge: number;
  carWidth: number;
  core: number;
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const mixed = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  a[3] + (b[3] - a[3]) * t,
];

function on(c: Curve, t: number): { x: number; y: number } {
  const a = 1 - t;
  const [k0, k1, k2, k3] = [a * a * a, 3 * a * a * t, 3 * a * t * t, t * t * t];
  return {
    x: k0 * c[0][0] + k1 * c[1][0] + k2 * c[2][0] + k3 * c[3][0],
    y: k0 * c[0][1] + k1 * c[1][1] + k2 * c[2][1] + k3 * c[3][1],
  };
}

const STEPS = 32;
function pieceOf(curves: Curve[], spell: Spell | null = null, from = 0, to = 1): Piece {
  const samples = [{ x: curves[0][0][0], y: curves[0][0][1], s: 0, z: 0 }];
  let length = 0;
  curves.forEach((c, j) => {
    for (let k = 1; k <= STEPS; k++) {
      const { x, y } = on(c, k / STEPS);
      const last = samples[samples.length - 1];
      length += Math.hypot(x - last.x, y - last.y);
      samples.push({ x, y, s: length, z: j + k / STEPS });
    }
  });
  return { curves, spell, length, from, to, samples };
}

/** The place `f` of the way along a piece (0 to 1), by the length of the line. */
export function along(piece: Piece, f: number): Place & { z: number } {
  const s = clamp(f, 0, 1) * piece.length;
  const { samples, curves } = piece;
  let low = 0;
  let high = samples.length - 1;
  while (high - low > 1) {
    const m = (low + high) >> 1;
    if (samples[m].s < s) low = m;
    else high = m;
  }
  const [a, b] = [samples[low], samples[high]];
  const z = a.z + ((b.z - a.z) * (s - a.s)) / (b.s - a.s || 1);
  const j = Math.min(curves.length - 1, Math.floor(z));
  const c = curves[j];
  const t = z - j;
  const q = 1 - t;
  const slope = (i: 0 | 1) => q * q * (c[1][i] - c[0][i]) + 2 * q * t * (c[2][i] - c[1][i]) + t * t * (c[3][i] - c[2][i]);
  return { ...on(c, t), angle: Math.atan2(slope(1), slope(0)), z };
}

/** The curves of a piece's first part, up to `f` of the way along it. */
export function firstPart(piece: Piece, f: number): Curve[] {
  const { z } = along(piece, f);
  const whole = Math.floor(z);
  const curves = piece.curves.slice(0, whole);
  const c = piece.curves[whole];
  if (c && z > whole) {
    const t = z - whole;
    const [ab, bc, cd] = [mixed(c[0], c[1], t), mixed(c[1], c[2], t), mixed(c[2], c[3], t)];
    const [abc, bcd] = [mixed(ab, bc, t), mixed(bc, cd, t)];
    curves.push([c[0], ab, abc, mixed(abc, bcd, t)]);
  }
  return curves;
}

const NOBODY: Spell = { last: "", team: "", from: 1, to: 1 };
const spellsOf = (race: StrandRace) => race.led ?? [{ ...NOBODY, to: race.laps }];

/** How far above or below its row's middle the line passes from one race to the next, so no two joins are level. */
function joint(races: StrandRace[], i: number, swing: number): number {
  if (i <= 0 || i >= races.length) return 0;
  const before = races[i - 1];
  const spells = spellsOf(before);
  const f = spells[spells.length - 1].from / before.laps;
  return swing * (0.245 * Math.sin(i * 2.16 + f * 3.8) + 0.122 * Math.cos(i * 0.91));
}

/** Room for what stands over and under the line: how far it swings, and how wide its threads spread */
interface Room {
  swing: number;
  spread: number;
}

/** One race of the line. A short spell in front gets more of the width than its laps, so a single lap can be found. */
function stretchOf(races: StrandRace[], index: number, row: Row, x0: number, room: Room, side: { up: 1 | -1 }): Stretch {
  const race = races[index];
  const spells = spellsOf(race);
  const loops = spells.length - 1;
  const { dir, cell: w, middle } = row;
  const { swing, spread } = room;
  const k = index - row.first;
  const at = (x: number, y: number, dx = 0, dy = 0): Point => [x0 + dir * x, middle + y, dir * dx, dy];
  const inY = k === 0 ? 0 : joint(races, index, swing);
  const outY = k === row.count - 1 ? 0 : joint(races, index + 1, swing);
  const start = at(0, inY, 0, spread * 0.84);
  const end = at(w, outY, 0, spread * 0.84);

  // Where each spell ends, as a share of the race's width: half by its laps, half shared evenly
  const pad = 0.045 + 0.068 / Math.max(1, loops);
  const breaks = [0];
  let sum = 0;
  for (const spell of spells.slice(0, -1)) {
    sum += 0.53 / spells.length + (0.47 * (spell.to - spell.from + 1)) / race.laps;
    breaks.push(pad + (1 - 2 * pad) * sum);
  }
  breaks.push(1);

  if (!loops) {
    const sweep = swing * (0.33 + 0.15 * Math.sin(race.laps * 0.3)) * side.up;
    const half = at(w * 0.51, sweep, 0, spread * 1.32);
    const curves: Curve[] = [
      [start, at(w * 0.19, inY, 0, spread * 1.56), at(w * 0.31, sweep, 0, spread * 1.55), half],
      [half, at(w * 0.72, sweep, 0, spread * 1.11), at(w * 0.84, outY, 0, spread * 0.83), end],
    ];
    return { index, row, x0, start, end, pieces: [pieceOf(curves, spells[0])] };
  }

  const knots = spells.slice(0, -1).map((spell, j) => {
    const next = spells[j + 1];
    const x = breaks[j + 1] * w;
    const before = x - breaks[j] * w;
    const after = breaks[j + 2] * w - x;
    const d = side.up;
    side.up = -d as 1 | -1;
    const share = (spell.to - spell.from + 1) / race.laps;
    const nextShare = (next.to - next.from + 1) / race.laps;
    const radius = Math.max(2.2, Math.min(swing * 0.87, before * 0.76, after * 0.76, (before + after) * 0.299));
    const vary = Math.sin((spell.to + 1) * 0.42 + race.round * 0.8);
    const peak = swing * clamp(0.68 + 0.35 * Math.sqrt(Math.max(share, nextShare)) + 0.08 * vary, 0.59, 1);
    const y = d * swing * (clamp(-0.45 + 0.19 * (loops - 1), -0.45, 0.15) + 0.06 * vary);
    const h = Math.max(5, peak - d * y);
    let lean = -d * dir * radius * (0.28 + 0.22 * Math.cos(spell.to * 0.2 + index));
    lean += radius * clamp((nextShare - share) * 0.63, -0.3, 0.3);
    lean = clamp(lean, -x + radius * 0.86 + 1, w - x - radius * 0.86 - 1);
    const topX = x + lean;
    const topY = y + d * h;
    const b = Math.min(spread * 0.93, radius * 0.4, h * 0.168);
    const bSide = Math.min(spread * 0.86, radius * 0.31);
    const bKnot = Math.min(spread * 0.54, radius * 0.22, h * 0.105);
    const right = Math.max(radius * 0.34, radius * 0.98 + lean * 0.46);
    const left = Math.max(radius * 0.34, radius * 0.98 - lean * 0.46);
    const rise = h * 0.48;
    const top = at(topX, topY, 0, -b);
    const entry = at(x, y, -d * bKnot, bKnot * 0.78);
    const exit = at(x, y, d * bKnot, bKnot * 0.78);
    const up: Curve = [entry, at(x + right, y + d * rise, -d * bSide, bKnot * 0.35), at(topX + radius * 1.42, topY, -d * bSide * 1.35, -b), top];
    const down: Curve = [top, at(topX - radius * 1.42, topY, d * bSide * 1.35, -b), at(x - left, y + d * rise, d * bSide, bKnot * 0.35), exit];
    return { x, y, d, rise, right, left, entry, exit, up, down, bKnot };
  });

  const pieces = spells.map((spell, j) => {
    const before = knots[j - 1];
    const after = knots[j];
    const distance = (after ? after.x : w) - (before ? before.x : 0);
    /** How far a run into or out of a knot reaches, so it leaves the loop smoothly and stays on its row */
    const reach = (knot: (typeof knots)[number], wide: number) =>
      Math.min(1.33, (distance * 0.54) / wide, (distance * 0.78) / knot.rise, (swing * 0.93 + knot.d * knot.y) / knot.rise);
    const thick = Math.min(spread * 1.5, distance * 0.22);
    let c1 = at(distance * 0.4, inY, 0, spread * 1.42);
    if (before) {
      const f = reach(before, before.left);
      c1 = at(before.x + before.left * f, before.y - before.d * before.rise * f, before.d * before.bKnot * 0.52, thick);
    }
    let c2 = at(w - distance * 0.4, outY, 0, spread * 1.42);
    if (after) {
      const f = reach(after, after.right);
      c2 = at(after.x - after.right * f, after.y - after.d * after.rise * f, -after.d * after.bKnot * 0.52, thick);
    }
    const curves: Curve[] = before ? [before.down] : [];
    curves.push([before ? before.exit : start, c1, c2, after ? after.entry : end]);
    if (after) curves.push(after.up);
    return pieceOf(curves, spell, breaks[j], breaks[j + 1]);
  });
  return { index, row, x0, start, end, pieces };
}

function turnOf(row: Row, next: Row, x: number, bulge: number, spread: number): Turn {
  const d = row.dir;
  const down = (next.middle - row.middle) / 2;
  const middle = row.middle + down;
  const b = spread * 0.84;
  const side = Math.min(spread * 1.1, bulge * 0.23);
  const a: Point = [x, row.middle, 0, b];
  const m: Point = [x + d * bulge, middle, -d * side, 0];
  const z: Point = [x, next.middle, 0, -b];
  const curves: Curve[] = [
    [a, [x + d * bulge * 0.61, row.middle, -d * side * 0.61, b], [x + d * bulge, middle - down * 0.6, -d * side, b * 0.6], m],
    [m, [x + d * bulge, middle + down * 0.6, -d * side, -b * 0.6], [x + d * bulge * 0.61, next.middle, -d * side * 0.61, -b], z],
  ];
  return { row, next, x, middle, piece: pieceOf(curves) };
}

/** The line's way in before the first race, or its way out after the last: a short run that thins to its end. */
function endOf(row: Row, x: number, bulge: number, spread: number, first: boolean): Piece {
  const far = x + (first ? -row.dir : row.dir) * bulge * 0.95;
  const [from, to] = first ? [far, x] : [x, far];
  const y = row.middle;
  const [a, b, c, e] = first ? [0.15, 0.36, 0.86, 0.84] : [0.84, 0.86, 0.36, 0.15];
  return pieceOf([[[from, y, 0, spread * a], [from + (to - from) * 0.36, y, 0, spread * b], [from + (to - from) * 0.72, y, 0, spread * c], [to, y, 0, spread * e]]]);
}

/** Folds a season's line into a box: three rows on a laptop, four on a tablet, and as many as it takes on a phone. */
export function strandOf(races: StrandRace[], W: number, H: number, phone: boolean): Strand {
  const n = races.length;
  const perRow = clamp(Math.floor((W * 0.876 - 16) / 44), 1, 4);
  const count = Math.min(n, W <= 610 ? Math.ceil(n / perRow) : W <= 940 ? 4 : 3);
  const rowHeight = H / count;
  const outside = phone ? Math.max(8, W * 0.025) : Math.min(44, W * 0.03);
  const bulge = Math.min(rowHeight * 0.407, W * (phone ? 0.048 : 0.045));
  const edge = outside + bulge + Math.min(rowHeight * 0.092, W * 0.014);
  const narrowest = (W - 2 * edge) / Math.ceil(n / count);
  const room = {
    swing: Math.min(rowHeight * (phone ? 0.319 : 0.321), narrowest * 0.53),
    spread: Math.min(rowHeight * 0.073, narrowest * 0.085),
  };

  const rows: Row[] = [];
  const stretches: Stretch[] = [];
  let first = 0;
  for (let index = 0; index < count; index++) {
    const here = Math.floor(n / count) + (index < n % count ? 1 : 0);
    const dir = index % 2 ? -1 : 1;
    const row: Row = { index, top: index * rowHeight, middle: (index + (phone ? 0.397 : 0.409)) * rowHeight, first, count: here, dir, cell: (W - 2 * edge) / here };
    rows.push(row);
    // Loops stand up and hang down by turns, from one side on each row
    const side = { up: (index % 2 ? 1 : -1) as 1 | -1 };
    for (let k = 0; k < here; k++) {
      stretches.push(stretchOf(races, first + k, row, dir > 0 ? edge + k * row.cell : W - edge - k * row.cell, room, side));
    }
    first += here;
  }
  const turns = rows.slice(1).map((next, i) => turnOf(rows[i], next, rows[i].dir > 0 ? W - edge : edge, bulge, room.spread));
  const last = rows[rows.length - 1];
  const into = endOf(rows[0], edge, bulge, room.spread, true);
  const out = endOf(last, last.dir > 0 ? W - edge : edge, bulge, room.spread, false);

  const order: Strand["order"] = [{ piece: into, race: null, row: 0 }];
  for (const row of rows) {
    for (const stretch of stretches.slice(row.first, row.first + row.count)) {
      for (const piece of stretch.pieces) order.push({ piece, race: stretch.index, row: row.index });
    }
    const turn = turns[row.index];
    order.push({ piece: turn ? turn.piece : out, race: null, row: row.index });
  }
  return {
    W, H, phone, rows, races: stretches, turns, into, out, order, rowHeight, edge, bulge,
    carWidth: phone ? clamp(narrowest * 0.32, 24, 34) : clamp(narrowest * 0.278, 41, 60),
    core: phone ? 1.55 : clamp(rowHeight * 0.0128, 1.8, 2.8),
  };
}

/** Where a hand `t` of the way across a race is on the line: the lap, who led it, and the car's place. */
export function lapAt(stretch: Stretch, t: number): { lap: number; spell: Spell; place: Place } {
  const at = clamp(t, 0, 1);
  const piece = stretch.pieces.find((p) => at < p.to) ?? stretch.pieces[stretch.pieces.length - 1];
  const f = clamp((at - piece.from) / (piece.to - piece.from || 1), 0, 1);
  const spell = piece.spell as Spell;
  const lap = Math.min(spell.to, spell.from + Math.floor(f * (spell.to - spell.from + 1)));
  return { lap, spell, place: along(piece, f) };
}

/** How far across its race the middle of a lap is, 0 to 1. */
export function lapPlace(stretch: Stretch, lap: number): number {
  const piece = stretch.pieces.find((p) => p.spell && p.spell.from <= lap && p.spell.to >= lap);
  if (!piece?.spell) return lap <= 1 ? 0 : 1;
  const { from, to } = piece.spell;
  return piece.from + ((piece.to - piece.from) * (lap - from + 0.5)) / (to - from + 1);
}

/** The part of the box that's a race's own, for its link: its cell, out to the edge at either end of a row. */
export function boxOf({ edge, W, rowHeight }: Strand, { x0, row }: Stretch) {
  const near = Math.min(x0, x0 + row.dir * row.cell);
  const left = near < edge + 1 ? 0 : near;
  const right = near + row.cell > W - edge - 1 ? W : near + row.cell;
  return { left, top: row.top, width: right - left, height: rowHeight, middle: near + row.cell / 2 - left };
}

/** What a hand at a point of the box is on: a race and how far across it, with the car's place on a turn or an end. */
export function handAt(strand: Strand, x: number, y: number): { race: number; t: number; place?: Place } {
  const { W, H, edge, bulge, rows, races, turns, into, out, rowHeight } = strand;
  const hx = clamp(x, 0, W);
  const hy = clamp(y, 0, H - 0.001);
  for (const turn of turns) {
    const outer = (hx - turn.x) * turn.row.dir;
    if (outer > 0 && hy >= turn.row.middle && hy <= turn.next.middle) {
      const angle = Math.atan2((hy - turn.middle) / (turn.next.middle - turn.middle), outer / bulge);
      const f = clamp((angle + Math.PI / 2) / Math.PI, 0, 1);
      // The race that's over ends where its row does, so its link and the race shown are always the same one
      return hy < turn.next.top
        ? { race: turn.row.first + turn.row.count - 1, t: 1, place: along(turn.piece, f) }
        : { race: turn.next.first, t: 0, place: along(turn.piece, f) };
    }
  }
  const row = rows[Math.min(rows.length - 1, Math.floor(hy / rowHeight))];
  const way = row.dir > 0 ? hx - edge : W - edge - hx;
  if (way < 0 && row.index === 0) return { race: 0, t: 0, place: along(into, 1 + way / (bulge * 0.95)) };
  const past = way - row.cell * row.count;
  if (past > 0 && row.index === rows.length - 1) return { race: races.length - 1, t: 1, place: along(out, past / (bulge * 0.95)) };
  const unit = clamp(way / row.cell, 0, row.count);
  const k = Math.min(row.count - 1, Math.floor(unit));
  return { race: row.first + k, t: unit - k };
}

/** The race over or under this one, for the up and down keys: the nearest across, on the next row. */
export function raceBeside(strand: Strand, race: number, down: boolean): number {
  const { rows, races, edge, W } = strand;
  const { row, x0 } = races[race];
  const next = rows[clamp(row.index + (down ? 1 : -1), 0, rows.length - 1)];
  const x = x0 + (row.dir * row.cell) / 2;
  const f = (next.dir > 0 ? x - edge : W - edge - x) / next.cell;
  return next.first + clamp(Math.floor(f), 0, next.count - 1);
}
