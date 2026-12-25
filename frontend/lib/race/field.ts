/**
 * The full result's picture: every car's place by lap as a line that runs into its row, with the car itself parked at the
 * end of it. A hand on the lines drives all the cars back to that lap; the car nearest the hand is the one that lights.
 *
 * Canvas and transforms, no React state, like the flag. The markup is the caller's: a field with a "lines" canvas, one
 * [data-car] element per car and a "tag", beside a list whose rows carry data-code.
 */
import { startPlace, type Car, type RaceLaps } from "./laps";
import { linePlaces, through } from "./flag";
import { ordinal, pauseAt } from "./story";

export interface FieldOptions {
  race: RaceLaps;
  colour: (car: Car) => string;
  /** The car whose line is lit when no hand is on the picture */
  lit: string;
  rows: HTMLElement;
}

const CHALK = "#E6E8E8";
const INK = "#15171B";
const SOFT = "#4A5058";
const PER_LAP = 8;
/** The cars' first drive, from the grid to their rows */
const DRIVE_MS = 3600;
/** How quickly the cars catch the hand: about a tenth of a second */
const CATCH_MS = 85;
/** Its places as its line draws them here, where every line runs into its car's own row: a disqualified car's too. */
function rowPlaces(car: Car): number[] {
  const p = linePlaces(car);
  if (car.disqualified) p[p.length - 1] = car.finish;
  return p;
}

/** The drive home when the hand leaves: over the line, then into the rows */
const HOME_MS = 640;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

interface Runner {
  car: Car;
  el: HTMLElement;
  row: HTMLElement;
  places: number[];
  path: Path2D;
}

export class Field {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tag: HTMLElement;
  private runners: Runner[];
  private race: RaceLaps;
  private solid: HTMLCanvasElement | null = null;
  private pale: HTMLCanvasElement | null = null;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private x0 = 0;
  private finish = 0;
  private parked = 0;
  private carWidth = 0;
  private pitch = 0;
  private y: number[] = [];
  private top = 0;
  private small = false;

  /** Where the cars are: 0 is the grid, the last lap is the line, one past it is parked */
  private at: number;
  private target: number;
  private last = 0;
  private started: number | null = null;
  private driving = false;
  private waiting = false;
  private home: { from: number; start: number | null } | null = null;
  private lit: string | null = null;
  private frameId = 0;
  private still = window.matchMedia("(prefers-reduced-motion: reduce)");
  private off = new AbortController();
  private watch: ResizeObserver;
  private seen: IntersectionObserver;
  private touch: { id: number; x: number; y: number; drag: boolean; upDown: boolean } | null = null;

  constructor(
    private field: HTMLElement,
    private options: FieldOptions,
  ) {
    this.race = options.race;
    this.canvas = field.querySelector('[data-f="lines"]') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext("2d") as CanvasRenderingContext2D;
    this.tag = field.querySelector('[data-f="tag"]') as HTMLElement;
    this.runners = this.race.cars.map((car) => ({
      car,
      el: field.querySelector(`[data-car="${car.code}"]`) as HTMLElement,
      row: options.rows.querySelector(`[data-code="${car.code}"]`) as HTMLElement,
      places: rowPlaces(car),
      path: new Path2D(),
    }));
    this.at = this.target = this.race.laps + 1;
    this.listen();
    this.watch = new ResizeObserver(() => this.measure());
    this.watch.observe(field);
    this.watch.observe(options.rows);
    // The race is driven once, the first time the picture is well in view
    this.waiting = !this.still.matches;
    if (this.waiting) this.at = this.target = 0;
    this.seen = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || !this.waiting) return;
        this.waiting = false;
        this.driving = true;
        this.draw();
      },
      { threshold: 0.3 },
    );
    this.seen.observe(field);
    // The laps and places along its edges are drawn, so they need drawing again once their font is in
    document.fonts.addEventListener("loadingdone", () => this.draw(), { signal: this.off.signal });
  }

  destroy() {
    this.off.abort();
    this.watch.disconnect();
    this.seen.disconnect();
    cancelAnimationFrame(this.frameId);
  }

  /** Lights one car's line and row, or none. */
  light(code: string | null) {
    if (code === this.lit) return;
    this.lit = code;
    this.draw();
  }

  /** Sends the cars to a lap, or back to their rows. */
  seek(lap: number | null) {
    this.waiting = this.driving = false;
    const target = lap === null ? this.race.laps + 1 : clamp(lap, 0, this.race.laps);
    if (lap === null && target !== this.target) this.home = { from: this.at, start: null };
    else if (lap !== null) this.home = null;
    this.target = target;
    if (this.still.matches) {
      this.at = target;
      this.home = null;
    }
    this.draw();
  }

  // ── Geometry ───────────────────────────────────────────────────────────────

  private x(lap: number) {
    return mix(this.x0, this.finish, lap / this.race.laps);
  }
  private rowY(place: number) {
    const i = clamp(Math.floor(place), 1, this.y.length - 2);
    return mix(this.y[i], this.y[i + 1], place - i);
  }

  measure() {
    const box = this.field.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return;
    this.W = box.width;
    this.H = box.height;
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    this.small = window.innerWidth <= 760;
    // Beside the list, each place sits on its row; above it (a phone), the picture has rows of its own
    const beside = Math.abs(this.options.rows.getBoundingClientRect().top - box.top) < box.height * 0.5;
    this.y = [0];
    if (beside) {
      for (const r of this.runners) {
        const b = r.row.getBoundingClientRect();
        this.y.push(b.top - box.top + b.height / 2);
      }
    } else {
      const head = 30;
      const gap = (box.height - head - 8) / this.runners.length;
      for (let i = 0; i < this.runners.length; i++) this.y.push(head + gap * (i + 0.5));
    }
    this.pitch = this.y[2] - this.y[1];
    this.top = this.y[1] - this.pitch / 2;
    this.carWidth = clamp(this.pitch * 0.96 * 2.26, 28, 104);
    this.x0 = this.small ? 25 : 38;
    this.parked = this.W - this.carWidth / 2 - 2;
    this.finish = this.parked - this.carWidth / 2 - (this.small ? 14 : 26);
    for (const r of this.runners) {
      r.el.style.width = `${this.carWidth}px`;
      r.path = this.path(r);
    }
    this.paint();
    this.draw();
  }

  private path(r: Runner) {
    const p = new Path2D();
    const end = r.car.laps;
    p.moveTo(this.x(0), this.rowY(r.places[0]));
    for (let q = 1; q <= end * PER_LAP; q++) p.lineTo(this.x(q / PER_LAP), this.rowY(through(r.places, q / PER_LAP)));
    if (!r.car.out) p.lineTo(this.finish, this.rowY(r.places[end]));
    return p;
  }

  /** Draws every line twice: in ink for the laps driven, pale for the laps to come. */
  private paint() {
    const { W, H, dpr, small } = this;
    const make = () => {
      const c = document.createElement("canvas");
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      const g = c.getContext("2d") as CanvasRenderingContext2D;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.lineCap = g.lineJoin = "round";
      return [c, g] as const;
    };
    const [solid, ink] = make();
    const [pale, grey] = make();
    const n = this.runners.length;
    for (const [i, r] of [...this.runners.entries()].reverse()) {
      const t = i / Math.max(1, n - 1);
      const width = mix(small ? 1.5 : 2, small ? 0.9 : 1.15, t);
      for (const [g, colour] of [
        [ink, `rgba(21,23,27,${mix(0.86, 0.46, t)})`],
        [grey, `rgba(110,119,127,${mix(0.4, 0.26, t)})`],
      ] as const) {
        g.strokeStyle = CHALK;
        g.lineWidth = width + (small ? 1.8 : 3);
        g.stroke(r.path);
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.stroke(r.path);
        if (r.car.out && r.car.laps > 0) {
          g.beginPath();
          g.arc(this.x(r.car.laps), this.rowY(r.places[r.car.laps]), small ? 2.4 : 3.4, 0, Math.PI * 2);
          g.fillStyle = CHALK;
          g.fill();
          g.lineWidth = 1.4;
          g.stroke();
        }
      }
    }
    this.solid = solid;
    this.pale = pale;
    this.canvas.width = solid.width;
    this.canvas.height = solid.height;
  }

  // ── Every frame ────────────────────────────────────────────────────────────

  private draw() {
    if (!this.frameId)
      this.frameId = requestAnimationFrame((now) => {
        this.frameId = 0;
        this.frame(now);
      });
  }

  private frame(now: number) {
    const { laps } = this.race;
    const step = this.last && now - this.last < 100 ? now - this.last : 16;
    this.last = now;
    let more = false;
    if (this.driving) {
      this.started ??= now;
      const t = (now - this.started) / DRIVE_MS;
      // An even drive, eased only at its two ends, so every lap gets its turn
      this.at = (laps + 1) * mix(t, ease(t), 0.45);
      if (t >= 1) {
        this.at = this.target = laps + 1;
        this.driving = false;
      } else more = true;
    } else if (this.home) {
      this.home.start ??= now;
      const t = clamp((now - this.home.start) / HOME_MS, 0, 1);
      const { from } = this.home;
      this.at = from >= laps ? mix(from, laps + 1, ease(t)) : t < 0.62 ? mix(from, laps, (t / 0.62) ** 1.5) : laps + ease((t - 0.62) / 0.38);
      if (t >= 1) {
        this.at = this.target;
        this.home = null;
      } else more = true;
    } else if (this.at !== this.target) {
      const d = this.target - this.at;
      this.at += d * (1 - Math.exp(-step / CATCH_MS));
      if (Math.abs(this.target - this.at) < 0.01) this.at = this.target;
      else more = true;
    }
    this.render();
    if (more) this.draw();
    else this.last = 0;
  }

  private render() {
    const { ctx, W, H, dpr, small, runners } = this;
    if (!this.solid || !this.pale) return;
    const { laps } = this.race;
    const lap = Math.min(this.at, laps);
    const parking = ease(this.at - laps);
    const hand = this.x(lap);
    const now = this.lit ?? this.options.lit;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const cut = Math.round((this.at >= laps ? W : hand) * dpr);
    if (cut > 0) ctx.drawImage(this.solid, 0, 0, cut, this.canvas.height, 0, 0, cut, this.canvas.height);
    if (cut < this.canvas.width)
      ctx.drawImage(this.pale, cut, 0, this.canvas.width - cut, this.canvas.height, cut, 0, this.canvas.width - cut, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = ctx.lineJoin = "round";
    this.frameOf(lap, now);
    const lit = runners.find((r) => r.car.code === now);
    if (lit) {
      const w = small ? 2.4 : 4;
      const colour = this.options.colour(lit.car);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, this.at >= laps ? W : hand, H);
      ctx.clip();
      for (const [width, c] of [
        [w + (small ? 3.4 : 5.4), CHALK],
        [w + (small ? 1.8 : 2.8), INK],
        [w, colour],
      ] as const) {
        ctx.lineWidth = width;
        ctx.strokeStyle = c;
        ctx.stroke(lit.path);
      }
      ctx.restore();
    }
    for (const r of runners) this.put(r, lap, parking, r.car.code === now);
    this.say(lap, parking, now);
  }

  /** The laps along the top, the grid down the side and the chequered line the cars finish on. */
  private frameOf(lap: number, now: string) {
    const { ctx, top, small, runners } = this;
    const { laps } = this.race;
    const bottom = this.y[this.y.length - 1] + this.pitch / 2;
    const size = small ? 3.5 : clamp(this.pitch / 5, 5, 8);
    ctx.fillStyle = INK;
    for (let col = 0; col < 2; col++)
      for (let i = 0, y = top; y < bottom - 0.5; i++, y += size)
        if ((i + col) % 2 === 0) ctx.fillRect(this.finish + col * size, y, size, Math.min(size, bottom - y));
    ctx.beginPath();
    for (let n = 0; n <= laps; n++) {
      const x = Math.round(this.x(n)) + 0.5;
      ctx.moveTo(x, top - 5);
      ctx.lineTo(x, top - (n % 10 ? 8 : 12));
    }
    ctx.strokeStyle = "#7C838B";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = `600 ${small ? 12 : 13}px Barlow, system-ui, sans-serif`;
    ctx.textBaseline = "alphabetic";
    // With only a start and a finish there's no lap to name, however far along its line a car is
    const moving = this.at < laps && !this.race.ends;
    const hand = clamp(this.x(lap), this.x0 + 14, this.finish - 14);
    ctx.textAlign = "center";
    ctx.fillStyle = SOFT;
    for (let n = 10; n <= laps - 2; n += 10) {
      const x = this.x(n);
      if (!moving || Math.abs(x - hand) > 46) ctx.fillText(n === 10 ? "Lap 10" : String(n), x, top - 17);
    }
    if (moving) {
      ctx.fillStyle = INK;
      ctx.font = `600 ${small ? 14 : 16}px Barlow, system-ui, sans-serif`;
      ctx.fillText(lap < 0.5 ? "Start" : `Lap ${Math.floor(lap + 1e-6) || 1}`, hand, top - 16);
      ctx.beginPath();
      ctx.moveTo(this.x(lap), top - 12);
      ctx.lineTo(this.x(lap), top - 2);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.font = `600 ${small ? 12 : 13}px Barlow, system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const r of runners) {
      if (small && this.pitch < 14 && r.places[0] % 2 === 0) continue;
      ctx.fillStyle = r.car.code === now ? INK : SOFT;
      ctx.fillText(String(startPlace(r.car) ?? "Pit"), 0, this.rowY(r.places[0]));
    }
  }

  private put(r: Runner, lap: number, parking: number, lit: boolean) {
    const { car, el, places } = r;
    const home = this.y[this.runners.indexOf(r) + 1];
    const n = Math.min(lap, car.laps);
    let x = this.x(n);
    let y = this.rowY(through(places, n));
    let opacity = 1;
    let turn = 0;
    const stopped = car.out && lap >= car.laps;
    if (car.out) {
      // A car that stopped waits where it did, then goes home without driving there
      if (parking > 0.5) {
        x = this.parked;
        y = home;
        opacity = (parking - 0.5) * 2;
      } else opacity = stopped ? 0.4 * (1 - parking * 2) : 1;
    } else {
      x = mix(x, this.parked, parking);
      y = mix(y, home, parking);
    }
    if (!stopped && parking === 0) {
      const w = 0.8;
      const a = Math.max(0, n - w);
      const b = Math.min(car.laps, n + w);
      const dy = this.rowY(through(places, b)) - this.rowY(through(places, a));
      turn = clamp(Math.atan2(dy, this.x(b) - this.x(a) + this.carWidth * 0.9), -0.32, 0.32);
    }
    el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) translate(-50%,-50%) rotate(${turn.toFixed(3)}rad)`;
    el.style.opacity = opacity.toFixed(2);
    el.style.zIndex = lit ? "2" : "1";
    r.row.classList.toggle("lit", lit && this.lit !== null);
  }

  /** The name beside the car under the hand. */
  private say(lap: number, parking: number, now: string) {
    const { tag, race } = this;
    const car = race.by[now];
    const quiet = race.ends || parking > 0 || this.driving || this.waiting || !car || (this.lit === null && this.at >= race.laps);
    tag.hidden = quiet;
    const n = Math.min(Math.floor(lap + 1e-6), car?.laps ?? 0);
    const at = Math.floor(lap);
    // As the lines draw them: at the flag, the official places
    const places = car ? rowPlaces(car) : [];
    // The start is told by the grid, and drawn where the lines begin
    const start = car && n === 0 ? startPlace(car) : places[n];
    const gone = car?.out && at >= Math.max(1, car.laps);
    const front = this.runners.filter((r) => r.places[at] <= 3 && r.car.laps >= at).sort((a, b) => a.places[at] - b.places[at]);
    if (race.ends) return;
    this.field.setAttribute("aria-valuenow", String(at));
    this.field.setAttribute(
      "aria-valuetext",
      `${lap < 1 ? "Start" : `Lap ${at}`}. ${front.map((r) => r.car.last).join(", ")} in front.${car ? ` ${car.last} ${gone ? "out" : start !== null ? ordinal(start) : "in the pit lane"}.` : ""}`,
    );
    if (quiet || !car) return;
    const out = car.out && lap >= car.laps;
    const gap = car.gaps[n];
    const pause = pauseAt(race, n, car);
    const red = pause?.kind === "red" ? (pause.inferred ? "Race stopped" : "Red flag") : null;
    const amount = out
      ? "Out"
      : n === 0
        ? start === null ? "" : "On the grid"
        : car.disqualified && n === car.laps
          ? "Disqualified"
          : (red ?? (gap !== null && gap > 0 ? `+${gap.toFixed(1)} s` : start !== 1 ? "" : n === race.laps && car.finish === 1 ? "Winner" : "Leading"));
    const [name, place, more] = tag.children;
    name.textContent = car.last;
    // Out on its first lap, a car that started there is only out
    place.textContent = start !== null ? ordinal(start) : lap < 1 ? "Pit lane" : "";
    more.textContent = amount;
    const x = this.x(Math.min(lap, car.laps));
    const y = this.rowY(through(places, Math.min(lap, car.laps)));
    const room = this.carWidth / 2 + (this.small ? 4 : 9);
    const right = x + room + tag.offsetWidth < this.W;
    tag.style.transform = `translate3d(${right ? x + room : x - room}px,${y}px,0) translate(${right ? "0" : "-100%"},-50%)`;
  }

  // ── The hand ───────────────────────────────────────────────────────────────

  private nearest(lap: number, y: number) {
    let best: string | null = null;
    let least = Infinity;
    for (const r of this.runners) {
      if (lap > r.car.laps && r.car.out) continue;
      const d = Math.abs(this.rowY(through(r.places, Math.min(lap, r.car.laps))) - y);
      if (d < least) {
        least = d;
        best = r.car.code;
      }
    }
    return best;
  }

  private hand(clientX: number, clientY: number) {
    const box = this.field.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    if (x > this.finish + 8) {
      // Over the parked cars: each one is its own row
      const i = clamp(Math.round((y - this.y[1]) / this.pitch), 0, this.runners.length - 1);
      this.lit = this.runners[i].car.code;
      if (!this.race.ends && (this.target <= this.race.laps || this.driving || this.waiting)) this.seek(null);
      else this.draw();
      return;
    }
    const lap = clamp((x - this.x0) / (this.finish - this.x0), 0, 1) * this.race.laps;
    if (this.race.ends) {
      // Nothing is known between the two ends, so the cars stay home and the line under the hand lights
      this.light(this.nearest(lap, y));
      return;
    }
    this.lit = this.nearest(lap, y);
    this.seek(lap);
  }

  private leave() {
    this.lit = null;
    if (this.driving || this.waiting) this.draw();
    else this.seek(null);
  }

  private listen() {
    const { field, options } = this;
    const signal = this.off.signal;
    field.addEventListener("pointermove", (e) => {
      const t = this.touch;
      if (e.pointerType === "mouse") {
        this.hand(e.clientX, e.clientY);
        return;
      }
      if (!t || t.id !== e.pointerId || t.upDown) return;
      if (!t.drag) {
        const dx = Math.abs(e.clientX - t.x);
        const dy = Math.abs(e.clientY - t.y);
        if (dy > 5 && dy > dx) {
          t.upDown = true;
          return;
        }
        if (dx < 3) return;
        t.drag = true;
      }
      this.hand(e.clientX, e.clientY);
    }, { signal });
    field.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse") {
        field.focus({ preventScroll: true });
        return;
      }
      this.touch = { id: e.pointerId, x: e.clientX, y: e.clientY, drag: false, upDown: false };
    }, { signal });
    field.addEventListener("pointerup", (e) => {
      if (e.pointerType === "mouse") return;
      if (this.touch && !this.touch.upDown && !this.touch.drag) this.hand(e.clientX, e.clientY);
      this.touch = null;
    }, { signal });
    field.addEventListener("pointercancel", () => (this.touch = null), { signal });
    field.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && this.leave(), { signal });
    field.addEventListener("blur", () => this.leave(), { signal });
    field.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const { laps } = this.race;
      const lap = Math.min(this.target, laps);
      const to: Record<string, number> = { ArrowLeft: Math.ceil(lap) - 1, ArrowRight: Math.floor(lap) + 1, PageDown: lap - 5, PageUp: lap + 5, Home: 0, End: laps };
      if (e.key in to) {
        this.lit ??= options.lit;
        this.seek(to[e.key]);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        const n = Math.floor(lap);
        const order = this.runners.filter((r) => r.car.laps >= n).sort((a, b) => a.places[n] - b.places[n]);
        const i = order.findIndex((r) => r.car.code === (this.lit ?? options.lit));
        this.lit = order[clamp(i + (e.key === "ArrowUp" ? -1 : 1), 0, order.length - 1)]?.car.code ?? null;
        this.draw();
      } else if (e.key === "Escape") this.leave();
      else return;
      e.preventDefault();
    }, { signal });
    options.rows.addEventListener("pointerover", (e) => {
      if (e.pointerType !== "mouse") return;
      const row = (e.target as HTMLElement).closest<HTMLElement>("[data-code]");
      if (row) this.light(row.dataset.code ?? null);
    }, { signal });
    options.rows.addEventListener("pointerleave", () => this.light(null), { signal });
  }
}
