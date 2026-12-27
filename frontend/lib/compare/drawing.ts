/** The scales on their canvas, in ink: the beam, the dial and its needle, and every driver's season as a turned weight. */
import { bodyFont, displayFont } from "@/lib/races/measure";
import { clamp, GEARED, lean, MARKS, marksUp, numbersOf, SECTOR, type Place, type Room } from "./room";

const INK = "#15171B";
const SOFT = "#4A5058";
const LINE = "#A3A9B0";
const GREY = "#7C838B";
const CHALK = "#E6E8E8";
const PALE = "#F6F8F8";
const PALE_REEDS = "rgba(230,232,232,.34)";
const RAD = Math.PI / 180;
const QUARTER = Math.PI / 2;

/** A driver's season as it hangs: one disc a race, as wide as the points it gave */
export interface Load {
  colour: string;
  gains: number[];
  won: boolean[];
  raced: boolean[];
}

/** A weight off the rail */
export interface Hung extends Place {
  load: Load;
  /** How far it swings, how it's turned, and how big it is */
  angle: number;
  spin: number;
  size: number;
  /** The end of the beam its cord runs to, when it has one */
  cord: Place | null;
  coloured: boolean;
}

/** Everything one frame shows. */
export interface Scene {
  room: Room;
  races: number;
  /** How much of the scales is drawn, from 0 to 1 */
  drawn: number;
  /** How many races are on the weights, a part of one too */
  time: number;
  /** The race under the hand, counted from 1, or null at rest */
  hand: number | null;
  /** While the weights are still being built */
  building: boolean;
  /** The beam's tilt, and the needle's lean after each race */
  tilt: number;
  leans: number[];
  /** The colour of whoever led at the race under the hand */
  leader: string;
  /** What the dial points out: a race, how far its arc runs, and its words */
  mark: { race: number; settled: boolean; name: string; words: string } | null;
  rail: { load: Load; swing: number; away: boolean; coloured: boolean }[];
  hung: Hung[];
  /** The beam's end a weight in the hand would go to */
  open: Place | null;
}

/** Draws one frame. `ratio` is the screen's pixels to a CSS one. */
export function drawScales(ink: CanvasRenderingContext2D, scene: Scene, ratio: number) {
  const { room, drawn } = scene;
  ink.setTransform(ratio, 0, 0, ratio, 0, 0);
  ink.clearRect(0, 0, room.width, room.height);
  ink.lineCap = "butt";
  ink.lineJoin = "round";
  const pen = new Pen(ink, room);
  // Fast at first, then it settles
  const eased = 1 - (1 - drawn) ** 3;
  trails(pen, scene, eased);
  dial(pen, scene, eased);
  legs(pen, scene, eased);
  record(pen, scene);
  for (const [i, { load, swing, away, coloured }] of scene.rail.entries()) {
    weight(pen, scene, load, { ...room.hooks[i], angle: away ? 0 : swing, size: room.weight.small, rod: eased, ghost: away, coloured, spin: 0 });
  }
  needleAndBeam(pen, scene, eased);
  if (scene.open) {
    ink.lineWidth = 2;
    pen.ring(scene.open.x, scene.open.y, 9 * room.scale, CHALK);
  }
  for (const it of scene.hung) weight(pen, scene, it.load, { ...it, rod: drawn < 1 ? clamp((drawn - 0.5) * 2, 0.02, 1) : 1, ghost: false });
}

class Pen {
  constructor(
    readonly ink: CanvasRenderingContext2D,
    readonly room: Room,
  ) {}

  line(x1: number, y1: number, x2: number, y2: number) {
    const { ink } = this;
    ink.beginPath();
    ink.moveTo(x1, y1);
    ink.lineTo(x2, y2);
    ink.stroke();
  }

  /** A part of a circle round the dial's middle, by the needle's lean. */
  arc(r: number, from: number, to: number) {
    const { ink, room } = this;
    ink.beginPath();
    ink.arc(room.middle, room.dial.y, r, QUARTER + Math.min(from, to), QUARTER + Math.max(from, to));
    ink.stroke();
  }

  /** The place on the dial so far out, at a lean. */
  at(r: number, angle: number): Place {
    const { middle, dial } = this.room;
    return { x: middle - r * Math.sin(angle), y: dial.y + r * Math.cos(angle) };
  }

  ring(x: number, y: number, r: number, fill: string) {
    const { ink } = this;
    ink.beginPath();
    ink.arc(x, y, r, 0, 7);
    ink.fillStyle = fill;
    ink.fill();
    ink.strokeStyle = INK;
    ink.lineWidth = 1.8;
    ink.stroke();
  }

  gear(x: number, y: number, r: number, teeth: number, turned: number, tooth: number) {
    const { ink } = this;
    const step = (2 * Math.PI) / teeth;
    ink.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a = turned + i * step + QUARTER;
      for (const [far, by] of [[-tooth, -0.3], [tooth, -0.16], [tooth, 0.16], [-tooth, 0.3]]) {
        ink.lineTo(x + (r + far) * Math.cos(a + by * step), y + (r + far) * Math.sin(a + by * step));
      }
    }
    ink.closePath();
    ink.fillStyle = CHALK;
    ink.fill();
    ink.strokeStyle = INK;
    ink.lineWidth = 1.4;
    ink.stroke();
  }
}

const SIDES = [-1, 1];

/** Where the beam has stood after each race, and the little scales its ends move past. */
function trails({ ink, room }: Pen, { leans, time }: Scene, eased: number) {
  const { arm, middle, pivot, scale } = room;
  ink.strokeStyle = LINE;
  ink.lineWidth = 0.8;
  ink.beginPath();
  for (const by of leans.slice(0, Math.floor(time + 1e-6))) {
    const [x, y] = [(arm + 10) * Math.cos(by / GEARED), (arm + 10) * Math.sin(by / GEARED)];
    ink.moveTo(middle - x, pivot + y);
    ink.lineTo(middle + x, pivot - y);
  }
  ink.stroke();
  ink.beginPath();
  for (let q = -marksUp(room); q <= MARKS; q++) {
    if (Math.abs(q) > MARKS * eased) continue;
    const from = arm + 13 * scale;
    const to = from + (q % 4 ? 6 : 11) * scale;
    for (const side of SIDES) {
      ink.moveTo(middle + side * from * Math.cos(q * RAD), pivot + from * Math.sin(q * RAD));
      ink.lineTo(middle + side * to * Math.cos(q * RAD), pivot + to * Math.sin(q * RAD));
    }
  }
  ink.strokeStyle = GREY;
  ink.lineWidth = 1;
  ink.stroke();
}

const LEADS = [1, 2, 3, 4, 5, 10, 15, 20, 25, 50, 75, 100, 150, 200, 300, 400];
const LONG = new Set([10, 25, 50, 100, 200]);

/** The dial: an arc a race, and the points ahead round its foot. */
function dial(pen: Pen, { races, drawn }: Scene, eased: number) {
  const { ink, room } = pen;
  const { middle, scale, phone, dial: at } = room;
  const open = eased * SECTOR;
  const rim = at.last + 5 * scale;
  ink.beginPath();
  ink.moveTo(middle, at.y);
  ink.arc(middle, at.y, at.last, QUARTER - open, QUARTER + open);
  ink.closePath();
  ink.fillStyle = "rgba(246,248,248,.55)";
  ink.fill();
  ink.strokeStyle = LINE;
  ink.lineWidth = 0.9;
  for (let i = 0; i <= races; i++) {
    const to = clamp(eased * 1.7 - (0.7 * i) / races, 0, 1) * SECTOR;
    if (to > 0) pen.arc(at.first + i * at.step, -to, to);
  }
  ink.strokeStyle = INK;
  ink.lineWidth = 1.6;
  pen.arc(at.last, -open, open);
  ink.lineWidth = 1;
  pen.arc(rim, -open, open);
  for (const side of SIDES) {
    const [from, to] = [pen.at(at.first, side * open), pen.at(rim, side * open)];
    pen.line(from.x, from.y, to.x, to.y);
  }
  ink.strokeStyle = GREY;
  pen.line(middle, at.y + at.first, middle, at.y + at.last);
  ink.strokeStyle = INK;
  ink.lineWidth = 1.1;
  ink.beginPath();
  const tick = (angle: number, long: number) => {
    const [from, to] = [pen.at(rim, angle), pen.at(rim + long, angle)];
    ink.moveTo(from.x, from.y);
    ink.lineTo(to.x, to.y);
  };
  for (const lead of LEADS) {
    for (const side of SIDES) if (Math.abs(lean(lead)) <= open) tick(side * lean(lead), (LONG.has(lead) ? 9 : 5) * scale);
  }
  tick(0, 11 * scale);
  ink.stroke();
  if (drawn < 1 && eased <= 0.9) return;
  ink.fillStyle = SOFT;
  ink.textAlign = "center";
  ink.textBaseline = "middle";
  const { out, size } = numbersOf(phone);
  ink.font = `500 ${size}px ${bodyFont()}`;
  for (const lead of at.leads) {
    for (const side of lead ? SIDES : [1]) {
      const q = pen.at(at.last + out, side * lean(lead));
      ink.fillText(String(lead), q.x, q.y);
    }
  }
  ink.fillText("points ahead", middle, at.y + at.last + (phone ? 36 : 45));
}

/** Its legs, and the rail everybody hangs from. */
function legs(pen: Pen, { drawn }: Scene, eased: number) {
  const { ink, room } = pen;
  const { scale, rail, middle, width, pad, rows, rowHeight, dial: at } = room;
  const rim = at.last + 5 * scale;
  ink.strokeStyle = INK;
  ink.lineWidth = 1.4;
  if (drawn === 1 || eased >= 0.6) {
    for (const side of SIDES) {
      for (const [angle, out] of [[20, 8], [22, 13]]) {
        const from = pen.at(rim, side * angle * RAD);
        pen.line(from.x, from.y, from.x - side * out * scale, rail);
      }
    }
  }
  for (let r = 0; r < rows; r++) {
    const y = rail + r * rowHeight;
    const half = (width / 2 - pad) * eased;
    ink.lineWidth = 1.8;
    pen.line(middle - half, y, middle + half, y);
    ink.lineWidth = 0.9;
    pen.line(middle - half, y - 4, middle + half, y - 4);
  }
}

/** The record on the dial: the dark part of each arc is the lead after that race, and one race is pointed out. */
function record(pen: Pen, { leans, time, hand, building, mark, leader }: Scene) {
  const { ink, room } = pen;
  const { middle, narrow, dial: at } = room;
  const full = Math.floor(time + 1e-6);
  ink.strokeStyle = INK;
  ink.lineWidth = Math.min(3.4, at.step * 0.34);
  ink.beginPath();
  leans.slice(0, full).forEach((by, i) => {
    if (Math.abs(by) < 1e-4) return;
    const r = at.first + (i + 1) * at.step;
    const from = Math.min(by, 0);
    ink.moveTo(middle - r * Math.sin(from), at.y + r * Math.cos(from));
    ink.arc(middle, at.y, r, QUARTER + from, QUARTER + Math.max(by, 0));
  });
  ink.stroke();
  ink.lineWidth = 1.1;
  ink.beginPath();
  ink.moveTo(middle, at.y + at.first);
  leans.slice(0, full).forEach((by, i) => {
    const q = pen.at(at.first + (i + 1) * at.step, by);
    ink.lineTo(q.x, q.y);
  });
  ink.stroke();
  if (!mark) return;

  const moving = hand !== null || building;
  const r = moving ? at.first + time * at.step : at.first + mark.race * at.step;
  const by = leans[mark.race - 1] ?? 0;
  ink.strokeStyle = INK;
  ink.lineWidth = 1.2;
  if (moving || mark.settled) pen.arc(r, -SECTOR, moving ? SECTOR : by);
  if (hand) {
    const here = at.first + hand * at.step;
    ink.lineWidth = 6.5;
    pen.arc(here, 0, by);
    ink.strokeStyle = leader;
    ink.lineWidth = 4;
    pen.arc(here, 0, by);
  }
  if (!moving && mark.settled) {
    const q = pen.at(r, by);
    pen.ring(q.x, q.y, narrow ? 4 : 5, CHALK);
  }
  if (narrow) return;
  // Its number and name, out at the right
  const q = pen.at(r, -SECTOR);
  pen.line(q.x, q.y, q.x + 9, q.y);
  ink.textAlign = "left";
  ink.textBaseline = "alphabetic";
  ink.font = `500 15px ${bodyFont()}`;
  ink.fillStyle = SOFT;
  const number = String(mark.race);
  ink.fillText(number, q.x + 16, q.y + 6);
  const wide = ink.measureText(number).width;
  ink.fillText(mark.words, q.x + 16, q.y - 16);
  ink.font = `600 21px ${displayFont()}`;
  ink.fillStyle = INK;
  ink.fillText(mark.name, q.x + 24 + wide, q.y + 6);
}

function needleAndBeam(pen: Pen, { tilt, time, hand, leader, hung }: Scene, eased: number) {
  const { ink, room } = pen;
  const { middle, pivot, scale, arm, narrow, fall, cord, dial: at } = room;
  const tiny = scale < 0.6;
  const turned = tilt * GEARED;
  const [tip, tail] = [pen.at(at.last - 3, turned), pen.at(-16 * scale, turned)];
  ink.globalAlpha = eased;
  for (const [colour, wide] of [[CHALK, 5], [INK, 2.2]] as const) {
    ink.strokeStyle = colour;
    ink.lineWidth = wide;
    pen.line(tail.x, tail.y, tip.x, tip.y);
  }
  const bead = pen.at(clamp(at.first + time * at.step, at.first, at.last), turned);
  pen.ring(bead.x, bead.y, (hand === null ? 5.5 : 7.5) * (tiny ? 0.8 : 1), hand === null ? CHALK : leader);
  ink.globalAlpha = 1;
  for (const { x, y, cord: end } of hung) {
    if (!end || Math.hypot(x - end.x, y - end.y - cord) >= fall * 0.24) continue;
    ink.strokeStyle = INK;
    ink.lineWidth = 1.4;
    pen.line(end.x, end.y, x, y);
  }

  ink.save();
  ink.translate(middle, pivot);
  ink.rotate(-tilt);
  const long = arm * eased;
  const [thick, thin] = [17 * scale, 4.5 * scale + 0.5];
  ink.beginPath();
  for (const [x, y] of [[-long, -thin], [0, -thick], [long, -thin], [long, thin], [0, thick], [-long, thin]]) ink.lineTo(x, y);
  ink.closePath();
  ink.fillStyle = CHALK;
  ink.fill();
  ink.strokeStyle = INK;
  ink.lineWidth = tiny ? 1.6 : 2.1;
  ink.stroke();
  // The lattice inside it
  const bars = narrow ? 10 : 20;
  ink.lineWidth = 0.9;
  ink.beginPath();
  for (const side of SIDES) {
    ink.moveTo(side * long * 0.06, -thick * 0.8);
    for (let i = 1; i <= bars; i++) {
      const along = 0.06 + (0.9 * i) / bars;
      ink.lineTo(side * long * along, (i % 2 ? 1 : -1) * (thick + (thin - thick) * along) * 0.8);
    }
  }
  ink.stroke();
  for (const side of SIDES) pen.ring(side * long, 0, 4.5 * (tiny ? 0.75 : 1), CHALK);
  ink.restore();

  ink.globalAlpha = eased;
  pen.gear(middle, pivot, 42 * scale, 48, -tilt, 2.6 * scale);
  ink.strokeStyle = INK;
  ink.lineWidth = 0.9;
  ink.beginPath();
  for (const r of [33, 12]) {
    ink.moveTo(middle + r * scale, pivot);
    ink.arc(middle, pivot, r * scale, 0, 7);
  }
  ink.stroke();
  ink.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = -tilt + (i * Math.PI) / 3;
    ink.moveTo(middle + 12 * scale * Math.cos(a), pivot + 12 * scale * Math.sin(a));
    ink.lineTo(middle + 33 * scale * Math.cos(a), pivot + 33 * scale * Math.sin(a));
  }
  ink.stroke();
  pen.ring(middle, pivot, 4 * scale, INK);
  pen.gear(middle, at.y, 10.5 * scale, 12, turned + Math.PI + Math.PI / 12, 2.6 * scale);
  pen.ring(middle, at.y, 2.4 * scale, INK);
  ink.globalAlpha = 1;
}

interface Hanging extends Place {
  angle: number;
  size: number;
  /** How much of its rod is drawn */
  rod: number;
  spin: number;
  coloured: boolean;
  /** Only its outline, where a weight on the scales came from */
  ghost: boolean;
}

/** A disc's half width and top */
type Disc = [half: number, top: number];

/** One driver's season, turned: the first race's disc at the foot, and a race without points a thin washer. */
function weight(pen: Pen, { races, time, hand }: Scene, load: Load, { x, y, angle, size, rod, spin, coloured, ghost }: Hanging) {
  const { ink, room } = pen;
  const { disc, height, point } = room.weight;
  const big = size > 0.6;
  // A screen pixel, whatever size the weight is
  const px = 1 / size;
  const foot = 12 + height;
  const full = Math.floor(time);
  const part = time - full;
  ink.save();
  ink.translate(x, y);
  ink.rotate(angle);
  ink.scale(size, size);
  ink.globalAlpha = ghost ? 0.3 : 1;
  ink.strokeStyle = INK;
  ink.lineWidth = (big ? 1.6 : 1) * px;
  pen.line(0, 0, 0, (foot + 3) * rod);
  if (rod >= 1) {
    ink.beginPath();
    ink.arc(0, foot + 3, Math.max(2.2, 1.3 * px), 0, 7);
    ink.fillStyle = INK;
    ink.fill();
  }

  const light: Disc[] = [];
  const dark: Disc[] = [];
  const none: Disc[] = [];
  const here: Disc[] = [];
  for (let k = 0; k < Math.min(races, full + (part > 0 ? 1 : 0)); k++) {
    const gain = load.gains[k] ?? 0;
    if (!load.raced[k] && gain <= 0) continue;
    const slot = foot - (k + 1) * disc;
    // The last one is still coming down the rod
    const it: Disc = [gain * point, k === full ? 12 + (slot - 12) * part * part : slot];
    if (gain <= 0) none.push(it);
    else if (hand === k + 1 && !coloured) here.push(it);
    else (load.won[k] ? dark : light).push(it);
  }
  const gap = Math.min(disc * 0.16, 1.6);
  const thick = disc - gap;
  const outline = (discs: Disc[], least: number) => {
    ink.beginPath();
    for (const [half, top] of discs) {
      const w = Math.max(half, least);
      if (big) ink.roundRect(-w, top + gap / 2, 2 * w, thick, Math.min(3, thick * 0.3, w));
      else ink.rect(-w, top + gap / 2, 2 * w, thick);
    }
  };
  const stroke = (big ? 1.25 : 0.8) * px;
  const plain = coloured ? load.colour : PALE;
  if (none.length) {
    ink.beginPath();
    const r = Math.max(4, 1.9 * px);
    for (const [, top] of none) ink.rect(-r, top + disc * 0.36, 2 * r, disc * 0.28);
    ink.fillStyle = plain;
    ink.fill();
    ink.lineWidth = (big ? 1 : 0.6) * px;
    ink.stroke();
  }
  ink.lineWidth = stroke;
  if (ghost) {
    outline([...light, ...dark], 1);
    ink.stroke();
    ink.restore();
    return;
  }
  for (const [discs, fill, line] of [[light, plain, stroke], [dark, INK, stroke], [here, load.colour, 2.2]] as const) {
    if (!discs.length) continue;
    outline(discs, 1.5 * px);
    ink.fillStyle = fill;
    ink.fill();
    ink.lineWidth = line;
    ink.stroke();
  }
  if (big) {
    // Reeds evenly round each rim, so they crowd at its edges and run round as it turns
    const step = Math.PI / 30;
    const first = -QUARTER + (((spin % step) + step) % step);
    const reeds = (discs: Disc[], colour: string) => {
      ink.beginPath();
      for (const [half, top] of discs) {
        for (let a = first; a < QUARTER; a += step) {
          ink.moveTo(half * Math.sin(a), top + gap / 2 + 1);
          ink.lineTo(half * Math.sin(a), top + gap / 2 + thick - 1);
        }
      }
      ink.strokeStyle = colour;
      ink.lineWidth = 0.8;
      ink.stroke();
    };
    reeds(light, coloured ? "rgba(21,23,27,.42)" : "rgba(21,23,27,.36)");
    reeds(dark, PALE_REEDS);
    reeds(here, "rgba(21,23,27,.42)");
  }
  ink.beginPath();
  ink.arc(0, 3, Math.max(3, 1.6 * px), 0, 7);
  ink.strokeStyle = INK;
  ink.lineWidth = (big ? 1.5 : 0.9) * px;
  ink.fillStyle = CHALK;
  ink.fill();
  ink.stroke();
  ink.restore();
}
