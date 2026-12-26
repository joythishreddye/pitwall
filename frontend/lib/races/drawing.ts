/**
 * The Races page's star: a season's line (strand.ts) painted on canvas, and the car a hand drives along it.
 *
 * Plain canvas and transforms, no React state: the hand has to be followed on every frame. The markup is the caller's;
 * the parts are found by their data-s names, and each race's link by data-race.
 */
import type { Spell } from "./lines";
import { displayFont, widthOf } from "./measure";
import { along, boxOf, firstPart, handAt, lapAt, lapPlace, raceBeside, strandOf, type Curve, type Place, type Strand, type Stretch, type StrandRace } from "./strand";

/** A race as the line draws it. */
export interface DrawnRace extends StrandRace {
  /** Not run yet, so its part is only in pencil */
  pencil: boolean;
  /** Its names on the line, the best first; the next is for when there's no room */
  names: string[];
}

/** What the hand is on: a race, and the lap under it with who led that lap (nobody when it isn't known). */
export interface Hand {
  race: number;
  lap: number;
  spell: Spell | null;
}

/** A pointer that's down: where it went down, and what was under the hand before it */
interface Press {
  id: number;
  x: number;
  y: number;
  touch: boolean;
  dragged: boolean;
  before: number | null;
  t: number;
}

export interface SeasonLineOptions {
  /** A team's colour as a hex */
  colour: (team: string) => string;
  /** The race and lap under the hand, or null at rest. `spoken` when a key moved it a lap, so it's read out */
  onHand: (hand: Hand | null, spoken: boolean) => void;
  /** The words under the line: the pointer can go to them and the race stays */
  words: HTMLElement;
}

const CHALK = "#E6E8E8";
const INK = "#15171B";
const GREY = "#A3A9B0";
/** The threads either side of the core: how far out, their colour and how thick */
type Thread = readonly [number, string, number];
const THREADS: Thread[] = [
  [1.29, "#A3A9B0", 0.58], [1.13, "#A3A9B0", 0.57], [0.98, "#949BA2", 0.55], [0.84, "#808990", 0.57], [0.71, "#717980", 0.6],
  [0.59, "#646C73", 0.61], [0.48, "#50575E", 0.62], [0.37, "#3F464D", 0.65], [0.265, "#30363C", 0.67], [0.165, "#22272C", 0.7],
];
const THREADS_PHONE: Thread[] = [[1.29, "#A3A9B0", 0.47], [0.98, "#8C949B", 0.46], [0.68, "#687078", 0.5], [0.38, "#353B41", 0.57]];
const THREADS_PENCIL: Thread[] = [[1.13, GREY, 0.5], [0.59, GREY, 0.5]];
/** How long a row takes to be drawn, in ms; a phone's many rows share a total */
const ROW_MS = { wide: 1300, phone: 1100 };
const ALL_MS = 4700;
/** How long a row takes to ink in: a line in many rows is done in 4.7 seconds all the same. */
export const rowTime = (rows: number, phone: boolean) => Math.min(phone ? ROW_MS.phone : ROW_MS.wide, ALL_MS / rows);
/** A press that moved this far is a drag, not a click */
const DRAG_PX = 7;

const PARTS = ["paper", "ink", "nib", "car"] as const;
type Part = (typeof PARTS)[number];

export class SeasonLine {
  private parts = {} as Record<Part, HTMLElement>;
  private paper: CanvasRenderingContext2D;
  private ink: CanvasRenderingContext2D;
  private nib: CanvasRenderingContext2D;
  private races: DrawnRace[] = [];
  private same = "";
  private links: HTMLAnchorElement[] = [];
  private strand: Strand | null = null;
  private W = 0;
  private H = 0;

  private active: number | null = null;
  private t = 1;
  private shown = "";
  private tabStop = 0;
  private byKey = false;
  private press: Press | null = null;
  /** What the last press did, for the click that follows it */
  private last: Press | null = null;
  private pointFrame = 0;
  private point: { x: number; y: number } | null = null;
  /** Where the line starts on the page, whatever has been scrolled */
  private corner = { x: 0, y: 0 };
  private drawFrame = 0;

  private still = window.matchMedia("(prefers-reduced-motion: reduce)");
  private narrow = window.matchMedia("(max-width: 760px)");
  private off = new AbortController();
  private watch: ResizeObserver;

  constructor(
    private stage: HTMLElement,
    private options: SeasonLineOptions,
  ) {
    for (const name of PARTS) {
      const el = stage.querySelector<HTMLElement>(`[data-s="${name}"]`);
      if (!el) throw new Error(`the season's line has no ${name}`);
      this.parts[name] = el;
    }
    const pen = (name: Part) => (this.parts[name] as HTMLCanvasElement).getContext("2d") as CanvasRenderingContext2D;
    this.paper = pen("paper");
    this.ink = pen("ink");
    this.nib = pen("nib");
    this.listen();
    this.watch = new ResizeObserver(() => {
      const { clientWidth: W, clientHeight: H } = stage;
      if (W !== this.W || H !== this.H) this.fold(false);
    });
    this.watch.observe(stage);
    // Names are measured to fit, and their font may come after them
    document.fonts.addEventListener("loadingdone", () => this.name(), { signal: this.off.signal });
  }

  destroy() {
    this.off.abort();
    this.watch.disconnect();
    cancelAnimationFrame(this.pointFrame);
    cancelAnimationFrame(this.drawFrame);
  }

  /**
   * Draws a season, inked in the first time; its links are already in the markup, in the same order. The same races
   * again (loaded once more, with nothing new) leave the line and the hand as they are, unless their links are new
   * ones: those went while the races loaded, and the hand and the names with them.
   */
  show(races: DrawnRace[]) {
    const same = JSON.stringify(races);
    const links = [...this.stage.querySelectorAll<HTMLAnchorElement>("[data-race]")];
    if (same === this.same && links.every((link, i) => link === this.links[i])) return;
    const draw = !this.same;
    this.same = same;
    this.races = races;
    this.links = links;
    this.tabStop = 0;
    this.links.forEach((link, i) => {
      link.tabIndex = i ? -1 : 0;
      link.removeAttribute("data-hot");
    });
    this.active = null;
    this.parts.car.toggleAttribute("data-out", true);
    this.press = this.last = null;
    this.forget();
    this.fold(draw);
    this.options.onHand(null, false);
  }

  /** Folds the line into the box as it is now, keeping the race under the hand. */
  private fold(draw: boolean) {
    const { stage } = this;
    this.W = stage.clientWidth;
    this.H = stage.clientHeight;
    this.locate();
    this.settle();
    // The canvases are wiped below, so the race under the hand is lit again
    this.shown = "";
    if (!this.races.length || this.W < 1 || this.H < 1) {
      this.strand = null;
      return;
    }
    const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
    for (const ctx of [this.paper, this.ink, this.nib]) {
      ctx.canvas.width = Math.round(this.W * dpr);
      ctx.canvas.height = Math.round(this.H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineJoin = ctx.lineCap = "round";
    }
    this.strand = strandOf(this.races, this.W, this.H, this.narrow.matches);
    const { car } = this.parts;
    car.style.width = `${this.strand.carWidth}px`;
    car.style.height = `${this.strand.carWidth * CAR_SHAPE}px`;
    this.name();
    this.print();
    if (this.active !== null) this.go(this.active, this.t);
    else if (draw && !this.still.matches) this.draw();
  }

  /** Whether a stretch of the line is still to come: a race not run, or the turn or end past the last one run. */
  private pencil(race: number | null, row: number): boolean {
    if (race !== null) return this.races[race].pencil;
    const { first, count } = (this.strand as Strand).rows[row];
    return this.races[Math.min(first + count - 1, this.races.length - 1)].pencil;
  }

  private print() {
    const strand = this.strand as Strand;
    const { paper } = this;
    paper.clearRect(0, 0, this.W, this.H);
    strand.order.forEach(({ piece, race, row }, i) => this.paint(paper, piece.curves, i ? this.pencil(race, row) : this.races[0].pencil));
    for (const { start, index, row } of strand.races) {
      if (index > row.first) dot(paper, start[0], start[1], strand.phone ? 1.9 : 3.1, this.races[index].pencil ? GREY : INK, CHALK);
    }
    for (const { piece, row } of strand.turns) this.arrow(along(piece, 0.5), this.pencil(null, row.index));
    const end = along(strand.out, 1);
    dot(paper, end.x, end.y, strand.phone ? 3.3 : 6.2, this.pencil(null, strand.rows.length - 1) ? GREY : INK, CHALK);
  }

  private arrow({ x, y }: Place, pencil: boolean) {
    const { paper } = this;
    const phone = this.strand?.phone;
    const s = phone ? 3.4 : 5.4;
    paper.beginPath();
    paper.moveTo(x - s, y - s * 0.65);
    paper.lineTo(x, y + s * 0.65);
    paper.lineTo(x + s, y - s * 0.65);
    stroke(paper, CHALK, phone ? 3.6 : 5);
    stroke(paper, pencil ? GREY : INK, phone ? 1.45 : 2);
  }

  /** Paints part of the line: its threads and core, or the leader's colour over them. It hides what it crosses. */
  private paint(ctx: CanvasRenderingContext2D, curves: Curve[], pencil: boolean, colour?: string) {
    if (!curves.length) return;
    const { phone, core } = this.strand as Strand;
    ctx.beginPath();
    thread(ctx, curves, 1.34);
    thread(ctx, curves, -1.34, true);
    ctx.closePath();
    ctx.fillStyle = CHALK;
    ctx.fill();
    for (const [away, tone, width] of pencil ? THREADS_PENCIL : phone ? THREADS_PHONE : THREADS) {
      ctx.beginPath();
      thread(ctx, curves, away);
      thread(ctx, curves, -away);
      stroke(ctx, tone, width);
    }
    ctx.beginPath();
    thread(ctx, curves, 0);
    if (!colour) {
      stroke(ctx, CHALK, core + 1.55);
      stroke(ctx, pencil ? GREY : INK, pencil ? core * 0.6 : core);
      return;
    }
    const width = phone ? 4.6 : 7.4;
    stroke(ctx, CHALK, width + 2.1);
    stroke(ctx, INK, width);
    stroke(ctx, colour, width - (phone ? 1.6 : 2.5));
  }

  /** The season inked in from its first race to its last, over the line in pencil. */
  private draw() {
    const { order, rows, phone } = this.strand as Strand;
    const each = rowTime(rows.length, phone);
    const lengths = rows.map((_, row) => order.filter((o) => o.row === row).reduce((n, o) => n + o.piece.length, 0));
    let row = 0;
    let walked = 0;
    const times = order.map((o) => {
      if (o.row !== row) [row, walked] = [o.row, 0];
      const from = each * (row + walked / lengths[row]);
      walked += o.piece.length;
      return { from, to: each * (row + walked / lengths[row]) };
    });
    const { paper } = this.parts;
    paper.style.opacity = ".32";
    this.stage.dataset.drawing = "";
    let start = 0;
    let done = 0;
    const pencil = (i: number) => (i ? this.pencil(order[i].race, order[i].row) : this.races[0].pencil);
    const frame = (now: number) => {
      start ||= now;
      const at = now - start;
      while (done < order.length && times[done].to <= at) {
        this.paint(this.ink, order[done].piece.curves, pencil(done));
        done++;
      }
      this.nib.clearRect(0, 0, this.W, this.H);
      if (done === order.length) {
        this.settle();
        return;
      }
      const { from, to } = times[done];
      const f = Math.max(0, (at - from) / (to - from || 1));
      if (f > 0) {
        this.paint(this.nib, firstPart(order[done].piece, f), pencil(done));
        const { x, y } = along(order[done].piece, f);
        dot(this.nib, x, y, phone ? 2.1 : 3.6, INK);
      }
      this.drawFrame = requestAnimationFrame(frame);
    };
    this.drawFrame = requestAnimationFrame(frame);
  }

  /** The line as it stands, all there: the end of its drawing, and where any hand cuts it short. */
  private settle() {
    cancelAnimationFrame(this.drawFrame);
    this.drawFrame = 0;
    this.parts.paper.style.opacity = "";
    delete this.stage.dataset.drawing;
    this.ink.clearRect(0, 0, this.W, this.H);
    this.nib.clearRect(0, 0, this.W, this.H);
  }

  /** Puts each race's link over its stretch, with the longest of its names that fits. */
  private name() {
    if (!this.strand) return;
    const { races, phone, W } = this.strand;
    const font = displayFont();
    const width = (text: string, size: number) => widthOf(text, `600 ${size}px ${font}`);
    for (const stretch of races) {
      const { index, row } = stretch;
      const link = this.links[index];
      if (!link) continue;
      const { left, top, width: wide, height, middle } = boxOf(this.strand, stretch);
      Object.assign(link.style, { left: `${left}px`, width: `${wide}px`, top: `${top}px`, height: `${height}px` });
      link.toggleAttribute("data-back", row.dir < 0);
      const tag = link.firstElementChild as HTMLElement;
      tag.style.left = `${middle}px`;
      tag.style.top = `${height * (phone ? 0.878 : 0.897)}px`;

      const [number, place] = tag.children as unknown as [HTMLElement, HTMLElement];
      const { names } = this.races[index];
      const room = row.cell - (phone ? 5 : 14);
      const beside = W <= 450 ? 0 : phone ? 20 : 25;
      let size = Math.max(phone ? 13 : 16, Math.min(phone ? 16 : 20, row.cell * (phone ? 0.162 : 0.101)));
      let numbered = beside > 0 && !(phone && width(names[0], size) + beside > room);
      if (width(names[0], size) + (numbered ? beside : 0) > room) {
        size = Math.max(phone ? 12 : 13, (size * (room - (numbered ? beside : 0))) / width(names[0], size));
        numbered = numbered && width(names[0], size) + beside <= room;
      }
      number.hidden = !numbered;
      place.textContent = names.find((n) => width(n, size) <= room) ?? names[names.length - 1];
      place.style.fontSize = `${size}px`;
    }
  }

  /** The hand is on a race: its leaders' colours, the car on the lap, and the words' turn. */
  private go(race: number, t: number, place?: Place, spoken = false) {
    const strand = this.strand;
    const stretch = strand?.races[race];
    if (!strand || !stretch) return;
    if (this.drawFrame) this.settle();
    if (race !== this.active || !this.shown) {
      if (this.active !== null) this.links[this.active]?.removeAttribute("data-hot");
      this.links[race]?.setAttribute("data-hot", "");
      this.light(stretch);
      this.shown = "";
    }
    this.active = race;
    this.t = Math.max(0, Math.min(1, t));
    const there = lapAt(stretch, this.t);
    const known = there.spell.last !== "";
    const under = this.links[race]?.querySelector<HTMLElement>("i");
    if (under) under.style.transform = `scaleX(${Math.max(0.025, this.t)})`;
    this.parts.car.toggleAttribute("data-out", !known);
    if (known) this.drive(place ?? there.place, this.options.colour(there.spell.team));
    const now = `${race} ${there.lap} ${there.spell.last}`;
    if (now === this.shown && !spoken) return;
    this.shown = now;
    this.options.onHand({ race, lap: there.lap, spell: known ? there.spell : null }, spoken);
  }

  private drive({ x, y, angle }: Place, colour: string) {
    const { car } = this.parts;
    const w = (this.strand as Strand).carWidth;
    car.style.setProperty("--paint", colour);
    car.style.transform = `translate3d(${x - w / 2}px, ${y - (w * CAR_SHAPE) / 2}px, 0) rotate(${angle}rad)`;
  }

  /** The race under the hand in its leaders' colours. */
  private light({ index, pieces, start, end }: Stretch) {
    const { ink } = this;
    const { pencil, led } = this.races[index];
    ink.clearRect(0, 0, this.W, this.H);
    if (pencil) return;
    const colour = (spell: Spell | null) => (led && spell ? this.options.colour(spell.team) : undefined);
    for (const { curves, spell } of pieces) this.paint(ink, curves, false, colour(spell));
    const r = this.strand?.phone ? 2.5 : 4.2;
    dot(ink, start[0], start[1], r, INK, colour(pieces[0].spell) ?? CHALK);
    dot(ink, end[0], end[1], r, INK, colour(pieces[pieces.length - 1].spell) ?? CHALK);
  }

  /** No race under the hand: the season's own words. */
  rest() {
    this.forget();
    if (this.active === null) return;
    this.links[this.active]?.removeAttribute("data-hot");
    this.active = null;
    this.shown = "";
    this.ink.clearRect(0, 0, this.W, this.H);
    this.parts.car.toggleAttribute("data-out", true);
    this.options.onHand(null, false);
  }

  private forget() {
    cancelAnimationFrame(this.pointFrame);
    this.pointFrame = 0;
    this.point = null;
  }

  /** Read when the line is folded and when a hand arrives, never as it moves: that could lay the page out each time. */
  private locate() {
    const { left, top } = this.stage.getBoundingClientRect();
    this.corner = { x: left + window.scrollX, y: top + window.scrollY };
  }

  private follow(e: PointerEvent, now: boolean) {
    this.point = { x: e.pageX - this.corner.x, y: e.pageY - this.corner.y };
    const run = () => {
      this.pointFrame = 0;
      if (!this.point || !this.strand) return;
      const { race, t, place } = handAt(this.strand, this.point.x, this.point.y);
      this.go(race, t, place);
    };
    if (now) {
      cancelAnimationFrame(this.pointFrame);
      run();
    } else this.pointFrame ||= requestAnimationFrame(run);
  }

  private listen() {
    const { stage, options } = this;
    const { signal } = this.off;
    const inside = (el: Element) => (to: EventTarget | null) => to instanceof Node && el.contains(to);
    const inStage = inside(stage);
    const inWords = inside(options.words);

    stage.addEventListener("pointerenter", () => this.locate(), { signal });
    stage.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      this.byKey = false;
      this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === "touch", dragged: false, before: this.active, t: this.t };
      this.last = this.press;
      this.follow(e, true);
    }, { signal });
    stage.addEventListener("pointermove", (e) => {
      if (!e.isPrimary || (e.pointerType === "touch" && !this.press)) return;
      const { press } = this;
      if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_PX) press.dragged = true;
      this.byKey = false;
      this.follow(e, false);
    }, { signal });
    stage.addEventListener("pointerup", (e) => {
      if (this.press?.id !== e.pointerId) return;
      this.follow(e, true);
      if (this.active !== null) this.stopAt(this.active);
      this.press = null;
    }, { signal });
    // The browser took the finger over, to scroll the page: what it was on before comes back
    stage.addEventListener("pointercancel", () => {
      const { press } = this;
      this.press = this.last = null;
      this.forget();
      if (press && press.before !== null) this.go(press.before, press.t);
      else this.rest();
    }, { signal });
    stage.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "touch") return;
      this.press = null;
      if (!this.byKey && !inWords(e.relatedTarget)) this.rest();
    }, { signal });
    options.words.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "touch" && !this.byKey && !inStage(e.relatedTarget)) this.rest();
    }, { signal });
    // A press that slid along the line isn't a click, and a finger's first tap on a race only shows it. Next's own click
    // handler comes after this one, and leaves a click alone that was prevented
    stage.addEventListener("click", (e) => {
      const { last } = this;
      this.last = null;
      const link = (e.target as Element).closest<HTMLElement>("[data-race]");
      if (!link || !last || e.detail === 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (last.dragged || (last.touch && last.before !== Number(link.dataset.race))) e.preventDefault();
    }, { signal });

    stage.addEventListener("focusin", (e) => {
      const link = (e.target as Element).closest<HTMLElement>("[data-race]");
      if (!link) return;
      const race = Number(link.dataset.race);
      this.stopAt(race);
      // By keyboard: a pointer's own press has already gone to its lap
      if (!this.press) {
        this.byKey = true;
        this.forget();
        this.go(race, this.active === race ? this.t : 1);
      }
    }, { signal });
    stage.addEventListener("focusout", (e) => {
      if (this.byKey && !inStage(e.relatedTarget) && !inWords(e.relatedTarget)) this.rest();
    }, { signal });
    stage.addEventListener("keydown", (e) => {
      const link = (e.target as Element).closest<HTMLElement>("[data-race]");
      if (link && this.key(e, Number(link.dataset.race))) e.preventDefault();
    }, { signal });
    this.still.addEventListener("change", () => {
      if (this.still.matches && this.active === null) this.settle();
    }, { signal });
  }

  private stopAt(race: number) {
    if (this.links[this.tabStop]) this.links[this.tabStop].tabIndex = -1;
    if (this.links[race]) this.links[race].tabIndex = 0;
    this.tabStop = race;
  }

  /** Arrow keys go from race to race (up and down between rows), with Shift from lap to lap. */
  private key(e: KeyboardEvent, race: number): boolean {
    const { strand } = this;
    if (!strand || e.altKey || e.ctrlKey || e.metaKey) return false;
    this.byKey = true;
    this.forget();
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.shiftKey && step) {
      const { laps, led } = this.races[race];
      if (!led) return true;
      const from = this.active === race ? lapAt(strand.races[race], this.t).lap : laps;
      this.go(race, lapPlace(strand.races[race], Math.max(1, Math.min(laps, from + step))), undefined, true);
      return true;
    }
    if (e.key === "Escape") {
      if (this.active === null) return false;
      this.rest();
      return true;
    }
    const last = this.races.length - 1;
    const to =
      step !== undefined ? race + step
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : e.key === "ArrowUp" || e.key === "ArrowDown" ? raceBeside(strand, race, e.key === "ArrowDown")
      : null;
    if (to === null) return false;
    const next = Math.max(0, Math.min(last, to));
    if (next === race) this.go(race, 1);
    else this.links[next]?.focus({ preventScroll: true });
    return true;
  }
}

/** The drawn car's height to its width (components/races/car.tsx) */
const CAR_SHAPE = 68 / 172;

/** One thread of the line, `away` from its middle: 0 is the core, 1 where the threads end. Joined on, it runs back. */
function thread(ctx: CanvasRenderingContext2D, curves: Curve[], away: number, back = false) {
  const x = (p: Curve[number]) => p[0] + p[2] * away;
  const y = (p: Curve[number]) => p[1] + p[3] * away;
  const run = back ? [...curves].reverse().map(([a, b, c, d]) => [d, c, b, a] as const) : curves;
  const from = run[0][0];
  if (back) ctx.lineTo(x(from), y(from));
  else ctx.moveTo(x(from), y(from));
  for (const [, a, b, c] of run) ctx.bezierCurveTo(x(a), y(a), x(b), y(b), x(c), y(c));
}

function stroke(ctx: CanvasRenderingContext2D, colour: string, width: number) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** A dot on the line, with the page showing round it and a middle of its own. */
function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, middle?: string) {
  const disc = (radius: number, fill: string) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  disc(r + 1.6, CHALK);
  disc(r, colour);
  if (middle) disc(r * 0.49, middle);
}
