/**
 * The hand on the season: it pulls the scale or the car, and the marker and the wheels follow on every frame.
 *
 * Plain transforms, no React state; React hears only of a race, once, when the hand comes to it. The markup is the
 * caller's: the parts are found by their data-s names, and a driver's line by data-slot.
 */
import { CAR } from "./air";
import { Wheels } from "./wheels";

export interface RewindOptions {
  /** The hand came to this race */
  onRace: (race: number) => void;
  /** A press on a driver's line that pulled nothing */
  onTap: (slot: number) => void;
  /** The hand let the car go after pulling it */
  onLetGo: () => void;
  /** The hand is on the page: whatever is still being drawn is finished at once */
  onTouch: () => void;
}

interface Pull {
  id: number;
  on: "car" | "scale";
  x: number;
  from: number;
  moved: boolean;
  /** A finger on the scale: it may be there to scroll the page, so it does nothing until it's lifted or goes sideways */
  waits: boolean;
  slot: number | null;
}

const PARTS = ["art", "scale", "needle", "travel", "front", "back"] as const;
type Part = (typeof PARTS)[number];

/** A press that moved less than this is a tap */
const TAP_PX = 3;
/** Half of the picture's width runs the whole season */
const REACH = 0.51;
/** The light on the line in front of the hand moves on this much a race */
const GLINT = 47.5;

export class Rewind {
  private parts = {} as Record<Part, HTMLElement | SVGElement>;
  private wheels = new Wheels();
  private year: number | null = null;
  private races = 1;
  private run = 1;
  private around = 500;
  /** Between two races as well as on one */
  private at = 0;
  private race = -1;
  private pull: Pull | null = null;
  private to: number | null = null;
  private frame = 0;
  private then = 0;
  private off = new AbortController();
  private still = window.matchMedia("(prefers-reduced-motion: reduce)");

  constructor(
    private stage: HTMLElement,
    private options: RewindOptions,
  ) {
    for (const part of PARTS) {
      const el = stage.querySelector<HTMLElement | SVGElement>(`[data-s="${part}"]`);
      if (!el) throw new Error(`rewind: no ${part}`);
      this.parts[part] = el;
    }
    this.listen();
  }

  /**
   * The season on the scale: its races, how many have been run, and the one it stands on, counted from 0. When the same
   * season is read again, with a new result or without, a hand on it keeps it.
   */
  show(year: number | null, races: number, run: number, at: number) {
    const same = year === this.year;
    if (same && races === this.races && run === this.run) return;
    this.year = year;
    this.races = races;
    this.run = run;
    if (same && this.pull && this.at <= run - 1) {
      // The page may be on the last race, which is another one now
      this.options.onRace(this.race);
      return this.paint();
    }
    this.drop();
    this.race = this.at = Math.min(Math.max(0, run - 1), at);
    this.paint();
  }

  /** How far the page moves for one turn of a wheel, once the car has a size. */
  size(around: number) {
    this.around = around;
    this.paint();
  }

  /** Straight to a race. */
  go(race: number) {
    if (this.run < 1) return;
    const at = Math.min(this.run - 1, Math.max(0, race));
    this.turn(at - this.at);
    this.at = at;
    this.paint();
    const near = Math.round(at);
    if (near === this.race) return;
    this.race = near;
    this.options.onRace(near);
  }

  private drop() {
    this.pull = this.to = null;
    this.parts.art.toggleAttribute("data-pulling", false);
  }

  destroy() {
    this.off.abort();
    cancelAnimationFrame(this.frame);
  }

  /** The scale from its first race's notch to its last's: where it starts and how long it is. */
  private track() {
    const { left, width } = this.parts.scale.getBoundingClientRect();
    return { left: left + width / this.races / 2, width: Math.max(1, width - width / this.races) };
  }

  private turn(races: number) {
    if (!races || this.races < 2) return;
    this.wheels.turn(((races * this.track().width) / (this.races - 1) / this.around) * 360);
    if (this.still.matches) this.wheels.settle();
    else this.wake();
  }

  private paint() {
    const { needle, travel, front, back } = this.parts;
    const along = this.races < 2 ? 0.5 : this.at / (this.races - 1);
    needle.style.transform = `translateX(${along * 100}%)`;
    travel.style.transform = `scaleX(${along})`;
    // The car is drawn facing left and turned round, so forward is the other way for it
    front.setAttribute("transform", `rotate(${(-this.wheels.at).toFixed(2)})`);
    back.setAttribute("transform", `rotate(${((-this.wheels.at * CAR.front.scale) / CAR.back.scale).toFixed(2)})`);
    this.stage.querySelector("[data-glint]")?.setAttribute("stroke-dashoffset", String(this.at * GLINT));
  }

  private wake() {
    if (this.frame) return;
    this.then = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    // Taken before it follows the hand, since that wakes it again
    const seconds = this.then ? (now - this.then) / 1000 : 1 / 60;
    this.follow();
    this.wheels.step(seconds);
    this.then = now;
    this.paint();
    if (!this.wheels.still || this.to !== null) this.frame ||= requestAnimationFrame(this.tick);
  };

  /** Goes to where the hand is now. A mouse can move many times in a frame. */
  private follow() {
    const { pull, to: x } = this;
    this.to = null;
    if (!pull || x === null) return;
    if (Math.abs(x - pull.x) > TAP_PX) pull.moved = true;
    if (pull.waits && !pull.moved) return;
    if (pull.on === "scale") this.go(this.under(x));
    else this.go(pull.from + ((x - pull.x) / Math.max(90, this.parts.art.clientWidth * REACH)) * (this.races - 1));
  }

  private under(x: number) {
    const { left, width } = this.track();
    return ((x - left) / width) * (this.races - 1);
  }

  private listen() {
    const { signal } = this.off;
    const { art, scale } = this.parts;
    const down = (on: Pull["on"]) => (e: Event) => {
      // Control and a click is a Mac's right click
      if (!(e instanceof PointerEvent) || e.button || e.ctrlKey || this.pull || this.run < 1) return;
      const el = on === "car" ? art : scale;
      // A mouse that drags would pick out words
      if (e.pointerType === "mouse") e.preventDefault();
      this.options.onTouch();
      const line = on === "car" && e.target instanceof Element ? e.target.closest<SVGElement>("[data-slot]") : null;
      const waits = on === "scale" && e.pointerType === "touch";
      this.pull = { id: e.pointerId, on, x: e.clientX, from: this.at, moved: false, waits, slot: line ? Number(line.dataset.slot) : null };
      el.setPointerCapture(e.pointerId);
      if (on === "car") art.toggleAttribute("data-pulling", true);
      else if (!waits) this.go(this.under(e.clientX));
    };
    art.addEventListener("pointerdown", down("car"), { signal });
    scale.addEventListener("pointerdown", down("scale"), { signal });
    window.addEventListener(
      "pointermove",
      (e) => {
        if (this.pull?.id !== e.pointerId) return;
        // The button came up where nothing heard it, over a menu or another window
        if (e.pointerType === "mouse" && !e.buttons) return this.drop();
        this.to = e.clientX;
        this.wake();
      },
      { signal, passive: true },
    );
    const up = (e: PointerEvent) => {
      const { pull } = this;
      if (pull?.id !== e.pointerId) return;
      this.follow();
      this.drop();
      // The browser took the finger to scroll the page: the season is where it was
      if (e.type === "pointercancel") return this.go(pull.from);
      if (pull.on === "scale") {
        if (!pull.moved) this.go(this.under(e.clientX));
        return;
      }
      if (pull.moved) this.options.onLetGo();
      else if (pull.slot !== null) this.options.onTap(pull.slot);
    };
    window.addEventListener("pointerup", up, { signal });
    window.addEventListener("pointercancel", up, { signal });
  }
}
