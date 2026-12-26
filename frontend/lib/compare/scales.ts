/**
 * The scales and the hand on them. A weight pulled off the rail hangs on the beam, the beam tips to the heavier side and
 * swings, and a hand on the dial builds the season up race by race.
 *
 * Its own frames and one canvas, no React state: the page hears only of what its words are about. The markup is the
 * caller's; this finds the canvas in it, and the drivers' links by their data-i.
 */
import type { Two } from "./words";
import { drawScales, type Load, type Scene } from "./drawing";
import { clamp, GEARED, lean, SECTOR, TIP_MOST, type Place, type Room } from "./room";

/** A season as the scales need it */
export interface Weights {
  year: number;
  /** Everybody, in championship order, with his points after each race that's been run */
  loads: (Load & { ref: string; after: number[] })[];
  /** The season's races, the ones to come too, and how many have been run */
  races: { label: string; day: string }[];
  run: number;
  /** The race that settled it between two, counted from 1, and what to say of it */
  tip: (on: Two) => { race: number; words: string };
}

/** What the page's words are about */
export interface View {
  on: Two;
  /** The side the next driver takes: 0 left, 1 right; `named` once somebody pressed a side */
  next: 0 | 1;
  named: boolean;
  /** The first of two picked, while the second is still to come */
  first: number | null;
  /** The driver the words are about, if one */
  who: number | null;
  /** The race under the hand, counted from 1 (0 is before the first), or null at rest */
  race: number | null;
  /** How many races are on the weights now */
  weighed: number;
}

/** How long the scales draw themselves, and the weights are built: the first time and for another season, in seconds */
const DRAW = 1.3;
const BUILD = 3.4;
const REBUILD = 2.1;
const FADE = 0.28;
/** A hand this long between two races, in seconds, is on the nearer one: the beam then leans as the points say */
const RESTS = 0.15;
/** The dial's arcs before there's a season */
const BARE_RACES = 24;

interface Body extends Place {
  i: number;
  mode: "hang" | "home" | "held";
  side: 0 | 1;
  /** Its speed, and how far it is from where it hangs */
  vx: number;
  vy: number;
  ox: number;
  oy: number;
  angle: number;
  turning: number;
  spin: number;
  spinning: number;
  size: number;
  /** Where the hand holds it */
  gx: number;
  gy: number;
  /** Still on its cord while it's held, and the side it was taken from */
  tied: boolean;
  from: 0 | 1 | null;
  beforeX: number | null;
  beforeV: number | null;
}

type Spot = { on: "rail" | "hung"; i: number } | { on: "dial"; time: number } | { on: "beam"; side: 0 | 1 } | { on: null };
interface Press extends Place {
  spot: Spot;
  /** On the dial with a finger: where the season was as it began to slide */
  time: number | null;
  /** A finger's: the race the season was left on before it came, or null for its end */
  was?: number | null;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const other = (side: 0 | 1): 0 | 1 => (side ? 0 : 1);
/** A mouse that has moved this long over the scales isn't only going by */
const PASSES_MS = 600;
/** Whether it's the link on a driver's name in the words (components/compare/words.tsx) */
export const onHisName = (it: EventTarget | null) => it instanceof Element && it.closest("[data-his-name]") !== null;

export class Scales {
  private canvas: HTMLCanvasElement;
  private ink: CanvasRenderingContext2D | null;
  private ratio = 1;
  private room: Room | null = null;
  private corner: Place = { x: 0, y: 0 };
  private season: Weights | null = null;

  private on: [number, number] = [0, 1];
  private bodies: Body[] = [];
  private next: 0 | 1 = 0;
  private named = false;
  private picked: number[] = [];

  /** Races on the weights, where the hand sent them, and how far behind it they are */
  private time = 0;
  private sent = 0;
  private lag = 0;
  private rested = 0;
  private running = false;
  private pinned = false;
  private byKeys: number | null = null;

  private tilt = 0;
  private tipping = 0;
  private leans: number[] = [];
  private goal: number[] = [];
  private tip = { race: 0, words: "" };
  private swing: number[] = [];
  private swinging: number[] = [];

  /** The driver under the mouse or the finger, and the one the keys are on: on the rail, then on his name in the words */
  private touched: number | null = null;
  private keyed: number | null = null;
  private chosen: number | null = null;
  private held: Body | null = null;
  private pulled: { side: 0 | 1; arm: number; from: number } | null = null;
  private press: Press | null = null;
  private strum = false;
  private eatClick = false;
  private flung: Place = { x: 0, y: 0 };
  private brushedAt: number | null = null;
  private movedAt = 0;
  /** How long a mouse has moved over the scales while the keys were on a link in the words, in ms */
  private passing = 0;
  private spinWay = 1;

  /** The scales draw themselves, then the weights are built */
  private opening: { t: number; build: number } | null = { t: 0, build: 0 };
  /** A season has been on them */
  private begun = false;
  private old: { picture: HTMLCanvasElement; left: number } | null = null;
  private frame = 0;
  private then = 0;
  private view = "";
  private off = new AbortController();
  private still = window.matchMedia("(prefers-reduced-motion: reduce)");

  constructor(
    private stage: HTMLElement,
    /** The words may be about something else now */
    private onView: (view: View) => void,
  ) {
    const canvas = stage.querySelector("canvas");
    if (!canvas) throw new Error("scales: no canvas");
    this.canvas = canvas;
    this.ink = canvas.getContext("2d");
    this.listen();
  }

  /** The room there is, and the season on the scales in it, or none yet, with these two on the beam. */
  lay(room: Room, season: Weights | null, on: Two) {
    const another = season !== this.season && !(season && this.renew(season));
    if (another) this.keepOld(season);
    this.size(room);
    if (another) this.show(season, on);
  }

  /**
   * The same season read again, with a new result or without: whatever a hand is doing goes on, and everybody is found again
   * where he hangs now. False when it's another season, or somebody has gone from it.
   */
  private renew(season: Weights): boolean {
    const was = this.season;
    if (was?.year !== season.year) return false;
    const now = was.loads.map(({ ref }) => season.loads.findIndex((l) => l.ref === ref));
    if (now.includes(-1)) return false;
    const moved = (i: number | null) => (i === null ? null : now[i]);
    const kept = (each: number[]) => season.loads.map(({ ref }) => each[was.loads.findIndex((l) => l.ref === ref)] ?? 0);
    this.season = season;
    this.on = [now[this.on[0]], now[this.on[1]]];
    for (const it of this.bodies) it.i = now[it.i];
    this.picked = this.picked.map((i) => now[i]);
    this.touched = moved(this.touched);
    this.keyed = moved(this.keyed);
    this.chosen = moved(this.chosen);
    const spot = this.press?.spot;
    if (spot && (spot.on === "rail" || spot.on === "hung")) spot.i = now[spot.i];
    this.swing = kept(this.swing);
    this.swinging = kept(this.swinging);
    // It may have a race fewer than it had: what a hand is on goes no further than its last
    const within = (race: number) => Math.min(race, season.run);
    this.sent = this.running || this.pinned ? within(this.sent) : season.run;
    this.time = within(this.time);
    if (this.byKeys !== null) this.byKeys = within(this.byKeys);
    if (this.press?.was) this.press.was = within(this.press.was);
    this.view = "";
    this.paired(false);
    if (this.still.matches && !this.held && !this.pulled) this.settle();
    this.tell();
    this.wake();
    return true;
  }

  /** Another season fades in over the one before it. */
  private keepOld(season: Weights | null) {
    if (!this.season || this.season.year === season?.year || this.still.matches || !this.canvas.width) return;
    const picture = document.createElement("canvas");
    picture.width = this.canvas.width;
    picture.height = this.canvas.height;
    picture.getContext("2d")?.drawImage(this.canvas, 0, 0);
    this.old = { picture, left: 1 };
  }

  /** The weights are built up from the first race. A season that only has new results is there at once. */
  private show(season: Weights | null, on: Two) {
    const again = season !== null && this.season?.year === season.year;
    // The scales may still be drawing themselves when the first season comes
    const drawn = this.opening ? Math.min(DRAW, this.opening.t) : DRAW;
    this.season = season;
    // The page starts afresh too, so it hears of this season even if it stands just as the last one did
    this.view = "";
    this.on = [...on];
    this.next = 0;
    this.named = this.strum = this.running = this.pinned = false;
    this.picked = [];
    this.touched = this.keyed = this.chosen = this.held = this.pulled = this.press = this.byKeys = null;
    this.lag = this.tilt = this.tipping = 0;
    this.swing = season?.loads.map(() => 0) ?? [];
    this.swinging = [...this.swing];
    this.cursor("");
    this.bodies = season ? [this.body(on[0], "hang", 0), this.body(on[1], "hang", 1)] : [];
    for (const it of this.bodies) it.size = 1;
    this.sent = season?.run ?? 0;
    this.paired(true);
    if (this.still.matches || again) {
      this.opening = null;
      this.settle();
    } else {
      this.time = 0;
      this.opening = { t: drawn, build: season ? (this.begun ? REBUILD : BUILD) : 0 };
    }
    if (season) this.begun = true;
    this.tell();
    this.wake();
  }

  private size(room: Room) {
    this.room = room;
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    const [width, height] = [Math.round(room.width * this.ratio), Math.round(room.height * this.ratio)];
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.old = null;
    }
    this.place();
    this.wake();
  }

  /** These two on the beam, as an address asks. */
  hang([left, right]: Two) {
    if (this.on[0] === left && this.on[1] === right) return;
    this.chosen = null;
    if (this.on[0] === right || this.on[1] === left) this.hangOn(this.on[0], 1);
    if (this.on[0] !== left) this.hangOn(left, 0);
    if (this.on[1] !== right) this.hangOn(right, 1);
    // Whoever was half picked was for the pair before
    this.picked = [];
    this.next = 0;
    this.named = false;
    if (this.still.matches) this.settle();
    this.tell();
    this.wake();
  }

  /** A tap, a click or Enter on a driver: he takes the next side unless he's up already, and the words are about him. */
  weigh(i: number) {
    if (!this.season) return;
    if (!this.opening) this.leaveTime();
    this.chosen = i;
    const up = this.on.indexOf(i);
    const side = up < 0 ? this.next : up ? 1 : 0;
    if (up < 0) this.hangOn(i, side);
    this.pickedOne(i, side);
    if (this.still.matches) this.settle();
    this.tell();
    this.wake();
  }

  /** The next driver goes on this one's side. */
  pickSide(i: number) {
    this.next = this.on[0] === i ? 0 : 1;
    this.named = true;
    this.picked = [];
    this.chosen = i;
    this.tell();
    this.wake();
  }

  /** The keys are on a driver, or on nobody; coming from another they brush his weight. */
  touch(i: number | null, way = 0) {
    if (i !== null) {
      // A race the season was left on gives way to him, and so does whoever a mouse is resting on
      if (this.running || this.pinned) this.leaveTime();
      this.touched = null;
    }
    this.keyed = i;
    if (i !== null && way && !this.still.matches) this.swinging[i] -= way * 1.3;
    // Before the next key, which may come before the next frame: Tab goes to the name that's in the words by then
    this.tell();
    this.wake();
  }

  /** The keys took the season to this race. */
  runTo(race: number) {
    if (!this.season) return;
    const to = clamp(race, 0, this.season.run);
    this.opening = null;
    this.lag = this.time - to;
    this.sent = this.byKeys = to;
    this.running = true;
    this.touched = null;
    this.wake();
  }

  /** The race the keys go on from: theirs, else the one a hand has the season on, else the last. */
  get atRace(): number {
    return this.byKeys ?? (this.running || this.pinned ? Math.round(this.sent) : (this.season?.run ?? 0));
  }

  /** The keys left the dial. */
  endRun() {
    if (this.byKeys === null) return;
    this.leaveTime();
    this.wake();
  }

  destroy() {
    this.off.abort();
    cancelAnimationFrame(this.frame);
  }

  /* What hangs where */

  private body(i: number, mode: Body["mode"], side: 0 | 1): Body {
    const at = mode === "hang" ? this.end(side) : (this.room?.hooks[i] ?? { x: 0, y: 0 });
    return {
      i, mode, side, ...at, vx: 0, vy: 0, ox: 0, oy: 0, angle: 0, turning: 0, spin: i * 0.7, spinning: 0,
      size: this.room?.weight.small ?? 1, gx: 0, gy: 0, tied: false, from: null, beforeX: null, beforeV: null,
    };
  }

  /** Where a weight hangs from that end of the beam. */
  private end(side: 0 | 1): Place {
    if (!this.room) return { x: 0, y: 0 };
    const { middle, arm, pivot, cord } = this.room;
    const way = side ? 1 : -1;
    return { x: middle + way * arm * Math.cos(this.tilt), y: pivot - way * arm * Math.sin(this.tilt) + cord };
  }

  private bodyOf = (i: number) => this.bodies.find((b) => b.i === i);

  private takeOff(i: number): Body {
    const up = this.bodyOf(i);
    if (up) return up;
    const it = this.body(i, "home", 0);
    it.angle = this.swing[i] ?? 0;
    this.bodies.push(it);
    return it;
  }

  /** On that side, from wherever it is now: it flies there by itself. */
  private settleOn(it: Body, side: 0 | 1) {
    const end = this.end(side);
    Object.assign(it, { mode: "hang", side, ox: it.x - end.x, oy: it.y - end.y, tied: false });
  }

  private hangOn(i: number, side: 0 | 1) {
    const it = this.takeOff(i);
    const was = this.on.indexOf(i);
    if (was === side) return this.settleOn(it, side);
    const before = this.on[side];
    if (was >= 0) {
      this.on.reverse();
      // The next driver still takes the place of the same one of the two
      this.next = other(this.next);
      const swapped = this.bodyOf(before);
      if (swapped) this.settleOn(swapped, other(side));
    } else {
      this.on[side] = i;
      const home = this.bodyOf(before);
      if (home) Object.assign(home, { mode: "home", tied: false, vy: Math.min(home.vy, 0) - 120 });
    }
    this.settleOn(it, side);
    it.spinning += this.spinWay * 2.2;
    this.spinWay = -this.spinWay;
    this.paired(false);
  }

  /** He's on that side: the next one goes on the other. */
  private pickedOne(i: number, side: 0 | 1) {
    this.next = other(side);
    this.named = false;
    this.picked = this.picked.length === 1 && this.picked[0] !== i ? [this.picked[0], i] : [i];
  }

  private paired(now: boolean) {
    if (!this.season) {
      this.goal = this.leans = [];
      return;
    }
    const [a, b] = this.on.map((i) => this.season?.loads[i].after ?? []);
    this.goal = a.map((points, k) => lean(points - b[k]));
    if (now || this.still.matches || this.leans.length !== this.goal.length) this.leans = [...this.goal];
    this.tip = this.season.tip(this.on);
  }

  private pointsOf(i: number, time: number): number {
    const after = this.season?.loads[i].after ?? [];
    const k = Math.floor(time);
    const before = k ? after[k - 1] : 0;
    return k >= after.length ? (after.at(-1) ?? 0) : before + (after[k] - before) * (time - k);
  }

  /** Where the needle comes to rest. A weight still on its way pulls less. */
  private balance(): number {
    const fall = this.room?.fall ?? 1;
    let lead = 0;
    for (const { mode, side, i, ox, oy } of this.bodies) {
      if (mode === "hang") lead += (side ? -1 : 1) * clamp(1.15 - Math.hypot(ox, oy) / (fall * 0.35), 0, 1) * this.pointsOf(i, this.time);
    }
    return lean(lead);
  }

  /** Everything where it ends up, at once. */
  private settle() {
    // One off the beam goes back to where he hung
    if (this.held && this.held.from !== null) this.settleOn(this.held, this.held.from);
    this.time = this.running || this.pinned ? this.sent : (this.season?.run ?? 0);
    this.lag = this.tipping = 0;
    this.leans = [...this.goal];
    this.held = this.pulled = null;
    this.old = null;
    this.bodies = this.bodies.filter((b) => b.mode === "hang");
    for (const it of this.bodies) Object.assign(it, { ox: 0, oy: 0, vx: 0, vy: 0, angle: 0, turning: 0, spinning: 0, size: 1 });
    this.swing = this.swing.map(() => 0);
    this.swinging = [...this.swing];
    this.tilt = this.balance() / GEARED;
    for (const it of this.bodies) Object.assign(it, this.end(it.side));
  }

  /* Time passes */

  private wake() {
    if (this.frame) return;
    this.then = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    // Two frames can have the same time in a browser that rounds it
    const seconds = this.then ? Math.min(Math.max(now - this.then, 1) / 1000, 0.05) : 1 / 60;
    this.then = now;
    const more = this.step(seconds);
    this.tell();
    this.draw();
    this.stage.toggleAttribute("data-moving", more);
    if (more) this.frame ||= requestAnimationFrame(this.tick);
  };

  /** Moves everything on by this much, and says whether anything still moves. */
  private step(dt: number): boolean {
    if (this.still.matches) {
      if (!this.held && !this.pulled) {
        this.opening = null;
        this.time = this.running || this.pinned ? this.sent : (this.season?.run ?? 0);
        this.tilt = this.balance() / GEARED;
      }
      for (const it of this.bodies) if (it.mode === "hang") Object.assign(it, this.end(it.side));
      return false;
    }
    let busy = false;
    if (this.old) {
      busy = true;
      this.old.left -= dt / FADE;
      if (this.old.left <= 0) this.old = null;
    }
    busy = this.passTime(dt) || busy;
    const ease = 1 - Math.exp(-dt * 11);
    this.goal.forEach((goal, k) => {
      const left = goal - this.leans[k];
      if (Math.abs(left) > 1e-4) busy = true;
      this.leans[k] = Math.abs(left) > 1e-4 ? this.leans[k] + left * ease : goal;
    });
    // The springs are stiff, so a frame is taken in short steps
    const steps = Math.max(1, Math.ceil(dt / 0.005));
    const h = dt / steps;
    busy = this.tipBeam(dt, steps, h) || busy;
    this.bodies = this.bodies.filter((it) => {
      const { gone, moving } = this.fly(it, dt, steps, h);
      busy = busy || moving;
      return !gone;
    });
    this.swing.forEach((angle, i) => {
      if (!angle && !this.swinging[i]) return;
      for (let k = 0; k < steps; k++) {
        this.swinging[i] += (-90 * this.swing[i] - 3.4 * this.swinging[i]) * h;
        this.swing[i] += this.swinging[i] * h;
      }
      if (Math.abs(this.swing[i]) < 0.0012 && Math.abs(this.swinging[i]) < 0.012) this.swing[i] = this.swinging[i] = 0;
      else busy = true;
    });
    return busy;
  }

  private passTime(dt: number): boolean {
    const run = this.season?.run ?? 0;
    let busy = false;
    if (this.opening) {
      busy = true;
      this.opening.t += dt;
      const { t, build } = this.opening;
      if (!this.running && !this.pinned) this.time = build ? clamp((t - DRAW) / build, 0, 1) * run : 0;
      if (t >= DRAW + build) this.opening = null;
    }
    if (this.running || this.pinned) {
      if (this.sent % 1) {
        busy = true;
        this.rested += dt;
        if (this.rested > RESTS) this.restOnRace();
      }
      this.lag *= Math.exp(-dt * 16);
      if (Math.abs(this.lag) < 0.004) this.lag = 0;
      else busy = true;
      this.time = clamp(this.sent + this.lag, 0, run);
    } else if (!this.opening && this.time !== run) {
      this.time += (run - this.time) * (1 - Math.exp(-dt * 6.5));
      if (Math.abs(run - this.time) < 0.01) this.time = run;
      busy = true;
    }
    return busy;
  }

  private tipBeam(dt: number, steps: number, h: number): boolean {
    if (this.pulled || this.held?.tied) {
      this.tipping *= Math.exp(-dt * 20);
      return true;
    }
    const hand = this.running || this.pinned;
    const stiff = hand ? 15 : this.opening ? 9.5 : 6;
    const damped = hand ? 0.5 : this.opening ? 0.3 : 0.23;
    const to = this.balance() / GEARED;
    for (let i = 0; i < steps; i++) {
      this.tipping += (stiff * stiff * (to - this.tilt) - 2 * damped * stiff * this.tipping) * h;
      this.tilt += this.tipping * h;
      if (Math.abs(this.tilt) > TIP_MOST) {
        this.tilt = clamp(this.tilt, -TIP_MOST, TIP_MOST);
        this.tipping *= -0.3;
      }
    }
    if (Math.abs(to - this.tilt) > 2e-5 || Math.abs(this.tipping) > 2e-4) return true;
    this.tilt = to;
    this.tipping = 0;
    return false;
  }

  /** A weight off the rail: to its end of the beam, or home, swinging under its hook and turning on its cord. */
  private fly(it: Body, dt: number, steps: number, h: number): { gone: boolean; moving: boolean } {
    const room = this.room;
    if (!room) return { gone: false, moving: false };
    let moving = it.mode !== "hang";
    const before = it.beforeX ?? it.x;
    if (it.mode === "hang") {
      const end = this.end(it.side);
      if (it.ox || it.oy) {
        moving = true;
        for (let i = 0; i < steps; i++) {
          it.vx += (-150 * it.ox - 15 * it.vx) * h;
          it.vy += (-150 * it.oy - 15 * it.vy) * h;
          it.ox += it.vx * h;
          it.oy += it.vy * h;
        }
        if (Math.hypot(it.ox, it.oy) < 0.15 && Math.hypot(it.vx, it.vy) < 3) it.ox = it.oy = it.vx = it.vy = 0;
      }
      it.x = end.x + it.ox;
      it.y = end.y + it.oy;
    } else if (it.mode === "home") {
      const hook = room.hooks[it.i];
      for (let i = 0; i < steps; i++) {
        it.vx += (130 * (hook.x - it.x) - 18 * it.vx) * h;
        it.vy += (130 * (hook.y - it.y) - 18 * it.vy) * h;
        it.x += it.vx * h;
        it.y += it.vy * h;
      }
      if (Math.hypot(it.x - hook.x, it.y - hook.y) < 0.8 && Math.hypot(it.vx, it.vy) < 14) {
        this.swing[it.i] = it.angle;
        this.swinging[it.i] = it.turning;
        return { gone: true, moving: true };
      }
    }
    it.beforeX = it.x;
    if (it.mode !== "held") {
      const { small } = room.weight;
      const size = small + (1 - small) * smooth(clamp((room.rail - it.y) / (room.fall * 0.3), 0, 1));
      it.size += (size - it.size) * (1 - Math.exp(-dt * 16));
      if (Math.abs(size - it.size) < 0.002) it.size = size;
      else moving = true;
    }
    const speed = (it.x - before) / dt;
    const push = clamp((speed - (it.beforeV ?? speed)) / dt, -9000, 9000);
    it.beforeV = speed;
    for (let i = 0; i < steps; i++) {
      it.turning += (-46 * it.angle - 3.2 * it.turning + push * 0.0042) * h;
      it.angle += it.turning * h;
    }
    it.angle = clamp(it.angle, -0.7, 0.7);
    it.spinning = (it.spinning + clamp(speed, -1500, 1500) * 0.04 * dt) * Math.exp(-dt * 1.5);
    it.spin += it.spinning * dt;
    if (Math.abs(it.angle) > 4e-4 || Math.abs(it.turning) > 4e-3 || Math.abs(it.spinning) > 0.03) moving = true;
    else it.angle = it.turning = it.spinning = 0;
    return { gone: false, moving };
  }

  /* What it shows */

  private get weighed(): number {
    return clamp(Math.round(this.time), 0, this.season?.run ?? 0);
  }

  /** Whose words show: the one in the hand or under it, else the one picked last. Never while the season runs. */
  private get who(): number | null {
    if (this.running || this.pinned) return null;
    return this.held?.i ?? this.touched ?? this.keyed ?? this.chosen;
  }

  private tell() {
    if (!this.season) return;
    const view: View = {
      on: [this.on[0], this.on[1]],
      next: this.next,
      named: this.named,
      first: this.picked.length === 1 ? this.picked[0] : null,
      who: this.who,
      race: this.running || this.pinned ? this.weighed : null,
      weighed: this.weighed,
    };
    const key = JSON.stringify(view);
    if (key === this.view) return;
    this.view = key;
    this.onView(view);
  }

  private draw() {
    const { ink, room, season } = this;
    if (!ink || !room) return;
    drawScales(ink, this.scene(room), this.ratio);
    if (this.old) {
      ink.setTransform(1, 0, 0, 1, 0, 0);
      ink.globalAlpha = Math.max(0, this.old.left);
      ink.drawImage(this.old.picture, 0, 0);
      ink.globalAlpha = 1;
    }
    this.canvas.toggleAttribute("data-bare", !season);
  }

  private scene(room: Room): Scene {
    const { season, held, opening } = this;
    const loads = season?.loads ?? [];
    const hand = this.running || this.pinned ? this.weighed : null;
    const { who } = this;
    const at = (hand ?? 0) - 1;
    const [left, right] = this.on;
    const leader = (loads[left]?.after[Math.max(at, 0)] ?? 0) >= (loads[right]?.after[Math.max(at, 0)] ?? 0) ? left : right;
    return {
      room,
      races: season?.races.length ?? BARE_RACES,
      drawn: opening ? clamp(opening.t / DRAW, 0, 1) : 1,
      time: this.time,
      hand,
      building: opening !== null,
      tilt: this.tilt,
      leans: this.leans,
      leader: loads[leader]?.colour ?? "",
      mark: this.mark(hand),
      rail: loads.map((load, i) => ({ load, swing: this.swing[i], away: this.bodyOf(i) !== undefined, coloured: i === who })),
      hung: [...this.bodies]
        .sort((x, y) => Number(x === held) - Number(y === held))
        .map(({ i, mode, side, x, y, angle, spin, size, tied }) => {
          const { x: endX, y: endY } = this.end(side);
          const cord = mode === "hang" || tied ? { x: endX, y: endY - room.cord } : null;
          return { load: loads[i], x, y, angle, spin, size, cord, coloured: i === who };
        }),
      open: held && !held.tied && held.y < room.rail - 14 ? this.hookOver(held.x < room.middle ? 0 : 1) : null,
    };
  }

  private hookOver(side: 0 | 1): Place {
    const { x, y } = this.end(side);
    return { x, y: y - (this.room?.cord ?? 0) };
  }

  /** The race the dial points out: the one under the hand, else the one that settled it. */
  private mark(hand: number | null): Scene["mark"] {
    const { season, tip } = this;
    if (!season?.run) return null;
    if (hand !== null || this.opening) {
      if (this.time <= 0) return null;
      const race = Math.max(this.weighed, 1);
      const { label, day } = season.races[race - 1];
      return { race, settled: false, name: label, words: day };
    }
    if (this.time !== season.run) return null;
    const race = tip.race || season.run;
    return { race, settled: tip.race > 0, name: season.races[race - 1].label, words: tip.words };
  }

  /* The hand */

  private place() {
    const { left, top } = this.stage.getBoundingClientRect();
    this.corner = { x: left + window.scrollX, y: top + window.scrollY };
  }

  private whereIs = (e: PointerEvent): Place => ({ x: e.pageX - this.corner.x, y: e.pageY - this.corner.y });

  /** What's under a place on the scales. */
  private spot({ x, y }: Place): Spot {
    const { room, season } = this;
    if (!room || !season) return { on: null };
    if (y >= room.rail - 6 && y <= room.height + 4) {
      if (x < room.pad - 4 || x > room.width - room.pad + 4) return { on: null };
      const i = this.rowAt(y) * room.per + clamp(Math.floor((x - room.pad) / room.pitch), 0, room.per - 1);
      return { on: "rail", i: Math.min(i, season.loads.length - 1) };
    }
    const hung = this.bodies.find(
      (b) => b.mode === "hang" && Math.abs(x - b.x) < room.weight.width / 2 + 6 && y > b.y - 8 && y < b.y + room.weight.height + 24,
    );
    if (hung) return { on: "hung", i: hung.i };
    const [dx, dy] = [x - room.middle, y - room.dial.y];
    const r = Math.hypot(dx, dy);
    if (dy > 0 && r > room.dial.first * 0.55 && r < room.dial.last + 12 && Math.abs(Math.atan2(dx, dy)) < SECTOR + 0.03) {
      return { on: "dial", time: clamp((r - room.dial.first) / room.dial.step, 0, season.run) };
    }
    const out = Math.abs(dx);
    if (out < room.arm + 16 && out > room.arm * 0.3 && Math.abs(y - (room.pivot + (dx < 0 ? 1 : -1) * out * Math.sin(this.tilt))) < 20) {
      return { on: "beam", side: dx < 0 ? 0 : 1 };
    }
    return { on: null };
  }

  private rowAt = (y: number) => (this.room ? clamp(Math.floor((y - this.room.rail) / this.room.rowHeight), 0, this.room.rows - 1) : 0);

  private enterTime(to: number, afresh = false) {
    this.opening = null;
    if (afresh || (!this.running && !this.pinned)) this.lag = this.time - to;
    this.running = true;
    this.send(to);
  }

  /** The hand is here, between two races or on one. Without motion there's nothing between two. */
  private send(to: number) {
    // It had come to rest on a race: it goes on from there
    if (this.rested > RESTS) this.lag = this.time - to;
    this.sent = this.still.matches ? Math.round(to) : to;
    this.rested = 0;
  }

  /** On to the whole race, from wherever it is. */
  private restOnRace() {
    this.sent = Math.round(this.sent);
    this.lag = this.time - this.sent;
  }

  private leaveTime() {
    this.running = this.pinned = false;
    this.byKeys = null;
    this.sent = this.season?.run ?? 0;
    this.lag = 0;
  }

  /** The browser took the finger to scroll the page: the season is where it was. */
  private takeBack(was: number | null) {
    this.touched = null;
    if (was === null) return this.leaveTime();
    this.running = false;
    this.pinned = true;
    this.sent = was;
    this.lag = this.time - was;
  }

  private cursor(shape: string) {
    if (this.stage.style.cursor !== shape) this.stage.style.cursor = shape;
  }

  /** The hand runs along the rail and the weights sway. */
  private brush({ x, y }: Place, ms: number) {
    const { room, brushedAt } = this;
    if (room && brushedAt !== null && !this.still.matches && y > room.rail) {
      const speed = clamp(((x - brushedAt) / Math.max(ms, 8)) * 16, -60, 60);
      const [low, high] = [Math.min(x, brushedAt) - room.pitch * 0.3, Math.max(x, brushedAt) + room.pitch * 0.3];
      const from = this.rowAt(y) * room.per;
      for (let i = from; i < Math.min(this.swing.length, from + room.per); i++) {
        if (room.hooks[i].x > low && room.hooks[i].x < high) this.swinging[i] = clamp(this.swinging[i] - speed * 0.035, -3.2, 3.2);
      }
    }
    this.brushedAt = x;
  }

  private listen() {
    const { signal } = this.off;
    const { stage } = this;
    const on = <K extends "pointermove" | "pointerdown" | "pointerup" | "pointerleave" | "pointerenter">(kind: K, act: (e: PointerEvent) => void) =>
      stage.addEventListener(kind, (e) => {
        // One finger at a time: a second one is no part of what the first is doing
        if (e.isPrimary) act(e);
      }, { signal });
    // His name in the words is the next stop after the rail, so they stay his until the focus has left it too
    document.addEventListener("focusin", (e) => {
      if (!onHisName(e.target) || !(e.target as Element).matches(":focus-visible")) return;
      this.keyed = this.who;
      this.touched = null;
    }, { signal });
    document.addEventListener("focusout", (e) => {
      if (onHisName(e.target) && document.hasFocus()) this.touch(null);
    }, { signal });
    on("pointerenter", () => this.place());
    on("pointermove", (e) => {
      const at = this.whereIs(e);
      const ms = e.timeStamp - this.movedAt;
      this.movedAt = e.timeStamp;
      if (e.pointerType === "touch") this.slide(at);
      else this.move(e, at, ms);
    });
    on("pointerleave", (e) => {
      if (e.pointerType === "touch" || this.held || this.pulled) return;
      this.touched = this.brushedAt = this.press = null;
      this.passing = 0;
      if (this.running && this.byKeys === null) this.leaveTime();
      this.wake();
    });
    on("pointerdown", (e) => this.down(e));
    on("pointerup", (e) => {
      if (e.pointerType === "touch") return this.lift();
      if (this.held || this.pulled) {
        // A hand that stopped first throws nothing
        if (e.timeStamp - this.movedAt > 80) this.flung = { x: 0, y: 0 };
        return this.drop();
      }
      if (this.press?.spot.on === "hung") this.pickSide(this.press.spot.i);
      this.press = null;
    });
    stage.addEventListener(
      "pointercancel",
      (e) => {
        if (!e.isPrimary) return;
        if (this.held || this.pulled) this.drop();
        if (this.press?.was !== undefined) this.takeBack(this.press.was);
        this.press = null;
        this.strum = false;
        this.wake();
      },
      { signal },
    );
    stage.addEventListener("dragstart", (e) => e.preventDefault(), { signal });
    // The click that ends a pull isn't one: it's stopped before the page hears it
    stage.addEventListener(
      "click",
      (e) => {
        if (!this.eatClick) return;
        this.eatClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      { signal, capture: true },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape") return;
        // The words go back to nobody, and his name with the focus on it would go with them: it's on the rail again
        if (this.who !== null && onHisName(document.activeElement)) {
          this.stage.querySelector<HTMLElement>(`[data-i="${this.who}"]`)?.focus({ preventScroll: true });
        }
        this.chosen = this.touched = this.keyed = null;
        this.leaveTime();
        this.tell();
        this.wake();
      },
      { signal },
    );
    this.still.addEventListener(
      "change",
      () => {
        if (this.still.matches) {
          this.opening = null;
          this.settle();
        }
        this.wake();
      },
      { signal },
    );
  }

  private move(e: PointerEvent, at: Place, ms: number) {
    // The button came up where nothing heard it, over a menu or another window
    if (!e.buttons) {
      if (this.held || this.pulled) this.drop();
      this.press = null;
    }
    const { press } = this;
    if (press && !this.held && !this.pulled && Math.hypot(at.x - press.x, at.y - press.y) > 5) this.pull(e, press);
    if (this.held || this.pulled) {
      this.drag(at, ms);
      return this.wake();
    }
    if (this.press) return;
    // A mouse going by takes nothing from under the keys, his name or a pair that's offered; one that goes on moving is a hand
    const on = document.activeElement;
    const keys = (this.keyed !== null && onHisName(on)) || on?.matches("[data-offer]:focus-visible");
    this.passing = keys ? this.passing + Math.min(ms, 50) : 0;
    if (keys && this.passing < PASSES_MS) return;
    const spot = this.spot(at);
    if (spot.on === "rail") this.brush(at, ms);
    else this.brushedAt = null;
    if (spot.on === "dial") {
      this.enterTime(spot.time);
      // From the keys, if they had it
      this.touched = this.byKeys = null;
      this.cursor("ns-resize");
    } else {
      if ((this.running || this.pinned) && this.byKeys === null) this.leaveTime();
      this.touched = spot.on === "rail" || spot.on === "hung" ? spot.i : null;
      this.cursor(spot.on ? "grab" : "");
    }
    this.wake();
  }

  private down(e: PointerEvent) {
    this.eatClick = false;
    // Control and a click is a Mac's right click
    if (e.button || e.ctrlKey) return;
    this.place();
    const at = this.whereIs(e);
    const spot = this.spot(at);
    if (e.pointerType === "touch") {
      this.strum = false;
      this.keyed = null;
      // The season is the finger's now, where the keys had it: their going doesn't take it to the end
      if (this.byKeys !== null) {
        this.byKeys = null;
        this.running = false;
        this.pinned = true;
      }
      this.press = { ...at, spot, time: null, was: this.pinned ? this.sent : null };
      // It may only be scrolling the page: a race it was left on stays until the finger lifts or goes along the rail
      if (spot.on !== "dial") this.touched = spot.on === "rail" || spot.on === "hung" ? spot.i : null;
      return this.wake();
    }
    if (e.target instanceof Element && e.target.closest("[data-side]")) return;
    // A press takes over from the keys, wherever they are
    this.keyed = null;
    this.touched = spot.on === "rail" || spot.on === "hung" ? spot.i : null;
    if (spot.on === "rail" || spot.on === "hung" || spot.on === "beam") this.press = { ...at, spot, time: null };
    else if (spot.on === null) {
      this.chosen = null;
      this.wake();
    }
    if (spot.on === "hung" || spot.on === "beam") e.preventDefault();
  }

  /** A press that moved: a weight comes off, or the beam goes with the hand. */
  private pull(e: PointerEvent, { spot, x, y }: Press) {
    const { room } = this;
    if (!room) return;
    // His weight is already up there
    if (spot.on === "rail" && this.bodyOf(spot.i)) {
      this.press = null;
      return;
    }
    this.stage.setPointerCapture(e.pointerId);
    this.leaveTime();
    this.chosen = this.opening = null;
    this.eatClick = true;
    this.cursor("grabbing");
    if (spot.on === "beam") {
      const out = Math.abs(x - room.middle);
      const way = spot.side ? 1 : -1;
      this.pulled = { side: spot.side, arm: Math.max(room.arm * 0.3, out), from: y - (room.pivot - way * out * Math.sin(this.tilt)) };
      return;
    }
    if (spot.on !== "rail" && spot.on !== "hung") return;
    const from = this.on.indexOf(spot.i);
    const it = this.takeOff(spot.i);
    Object.assign(it, {
      gx: clamp((x - it.x) / it.size, -room.weight.width / 2, room.weight.width / 2),
      gy: clamp((y - it.y) / it.size, 0, room.weight.height + 12),
      tied: it.mode === "hang",
      from: from < 0 ? null : from,
      mode: "held",
      vx: 0,
      vy: 0,
    });
    this.held = it;
    this.touched = null;
  }

  private drag({ x, y }: Place, ms: number) {
    const { room, held, pulled } = this;
    if (!room) return;
    const seconds = Math.max(ms, 8) / 1000;
    const tipTo = (to: number) => {
      this.tipping = clamp((to - this.tilt) / seconds, -6, 6);
      this.tilt = to;
    };
    if (pulled) {
      const down = Math.asin(clamp((y - pulled.from - room.pivot) / pulled.arm, -0.5, 0.5));
      return tipTo(clamp(pulled.side ? -down : down, -TIP_MOST, TIP_MOST));
    }
    if (!held) return;
    const before = { x: held.x, y: held.y };
    // It grows as the hand lifts it, always about the point he's holding
    const { small } = room.weight;
    if (held.from === null) held.size = small + (1 - small) * smooth(clamp((room.rail + 8 - y) / (room.fall * 0.36), 0, 1));
    held.x = x - held.gx * held.size;
    held.y = y - held.gy * held.size;
    this.flung = {
      x: this.flung.x * 0.5 + ((held.x - before.x) / seconds) * 0.5,
      y: this.flung.y * 0.5 + ((held.y - before.y) / seconds) * 0.5,
    };
    if (held.from === null) return;
    const way = held.from ? 1 : -1;
    const to = clamp(Math.asin(clamp((held.y - room.cord - room.pivot) / room.arm, -0.9, 0.9)) * -way, -TIP_MOST, TIP_MOST);
    const end = { x: room.middle + way * room.arm * Math.cos(to), y: room.pivot - way * room.arm * Math.sin(to) + room.cord };
    held.tied = Math.hypot(held.x - end.x, held.y - end.y) < room.fall * 0.2;
    if (held.tied) tipTo(to);
  }

  private drop() {
    const { held: it, room } = this;
    this.held = this.pulled = this.press = null;
    this.cursor("");
    // The browser sends the click right after; one that never comes mustn't be kept for later
    setTimeout(() => (this.eatClick = false), 60);
    if (it && room) {
      it.vx = clamp(this.flung.x, -2600, 2600);
      it.vy = clamp(this.flung.y, -2600, 2600);
      it.mode = "home";
      if (it.y > room.rail - 24 && it.vy > -300) {
        // Let go down at the rail: back where he was
        if (it.from !== null) this.settleOn(it, it.from);
      } else {
        const side = it.tied && it.from !== null ? it.from : it.x + it.vx * 0.12 < room.middle ? 0 : 1;
        this.hangOn(it.i, side);
        if (it.from === null) this.pickedOne(it.i, side);
      }
      it.tied = false;
    }
    this.flung = { x: 0, y: 0 };
    if (this.still.matches) this.settle();
    this.tell();
    this.wake();
  }

  /** A finger sideways along the rail picks, and sideways over the dial runs the season; up and down still scrolls. */
  private slide(at: Place) {
    const { press, room, season } = this;
    if (!press || !room || !season) return;
    const dx = at.x - press.x;
    // More down than across is the page's
    const across = Math.abs(dx) > Math.abs(at.y - press.y);
    if (press.spot.on === "dial") {
      if (press.time === null) {
        if (Math.abs(dx) < 6 || !across) return;
        press.x = at.x;
        press.time = this.pinned ? this.sent : press.spot.time;
        this.touched = null;
        this.enterTime(press.time, true);
        this.pinned = true;
      } else this.send(clamp(press.time + (dx / (room.dial.last * 1.3)) * season.races.length, 0, season.run));
      return this.wake();
    }
    if (press.spot.on !== "rail") return;
    if (!this.strum) {
      if (Math.abs(dx) <= 8 || !across) return;
      this.strum = true;
      this.leaveTime();
    }
    const along = { x: at.x, y: press.y };
    const spot = this.spot(along);
    this.brush(along, 16);
    if (spot.on === "rail") this.touched = spot.i;
    this.wake();
  }

  /** The finger let go. */
  private lift() {
    const { press, strum, touched } = this;
    this.press = this.brushedAt = null;
    this.strum = false;
    if (!press) return;
    if (press.spot.on === "dial") {
      if (press.time === null) {
        this.touched = null;
        this.enterTime(press.spot.time, true);
      }
      this.restOnRace();
      this.running = false;
      this.pinned = true;
    } else {
      this.leaveTime();
      if (press.spot.on === null) this.chosen = null;
    }
    if (press.spot.on === "rail") {
      this.touched = null;
      if (strum) {
        this.eatClick = true;
        setTimeout(() => (this.eatClick = false), 60);
        if (touched !== null) this.weigh(touched);
      }
    }
    if (press.spot.on === "hung") {
      this.touched = null;
      this.pickSide(press.spot.i);
    }
    this.wake();
  }
}
