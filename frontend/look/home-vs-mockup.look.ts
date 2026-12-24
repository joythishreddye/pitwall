import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type Page, type TestInfo } from "@playwright/test";
import { blockOutside, OUT, runOf, shotsDir, watch } from "./kit";

// The homepage beside the mockup he picked on Dec 13 (task 023; his Dec 22 rule: a design change passes only if it beats
// the best version so far side by side). Both pages get the same states, window sizes, moments and mouse path, and each
// is saved as shots and as numbers: the draw's timings, the tracks' size, the rings' strength, every colour on the
// resting map, the lens's lag behind the mouse, whether its label names the track under it while it moves, and where
// the lens rests when the mouse stops. Each window size gets compare-<state>.md, the mockup's numbers beside the
// build's. The mockup is a private file, never in the repo: LOOK_REFERENCE names it (its absolute path), and without it
// this look is skipped.
const REFERENCE = process.env.LOOK_REFERENCE?.trim() ?? "";
test.skip(!REFERENCE || !existsSync(REFERENCE), "LOOK_REFERENCE names no mockup file");

// The mockup picks its state from the address's hash; the build from a saved briefing at a moment (as home.look.ts)
const STATES = [
  { name: "off-season", example: "off-season-2026", at: "2026-12-09T13:00:00Z", walk: true },
  { name: "race-week", example: "race-week-abu-dhabi", at: "2026-12-03T12:00:00Z", walk: true },
  { name: "after-race", example: "after-race-abu-dhabi", at: "2026-12-06T18:00:00Z", walk: false },
] as const;
type Who = "mockup" | "build";

// The mockup's fonts come from Google Fonts; the look stays off the network, so they're served from the repo's copies
const FONT_FILES = [
  ["Barlow Condensed", 600, "barlow-condensed-600-latin.woff2"],
  ["Barlow Condensed", 800, "barlow-condensed-800-latin.woff2"],
  ["Barlow", 400, "barlow-400-latin.woff2"],
  ["Barlow", 500, "barlow-500-latin.woff2"],
  ["Barlow", 600, "barlow-600-latin.woff2"],
] as const;

// How long after the tracks appear the settled shot is taken (the mockup's draw ends at 2.3s, its lens is open by 2.5s)
const SETTLED_MS = 6000;
// The mouse's speeds: an easy glide across a row, and a flick
const GLIDE = 600;
const FLICK = 1500;
// When the filmstrip shoots, in ms after the tracks appear (his window's neighbour, 1440, off-season)
const STRIP = [0, 150, 300, 500, 750, 1000, 1300, 1600, 2000, 2400, 3000];

interface Frame {
  t: number;
  x: number;
  y: number;
  r: number;
  a: number;
  n: string;
  px: number | null;
  py: number | null;
  sy: number;
}
interface Mark {
  t: number;
  name: string;
}
interface Laf {
  start: number;
  dur: number;
  block: number;
}
interface Track {
  round: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Probe {
  start(who: Who): void;
  mark(name: string): void;
  stop(): { frames: Frame[]; marks: Mark[]; lafs: Laf[] };
  tracks(who: Who, names: Record<string, string>): Track[];
  field(who: Who): { x: number; y: number };
  lens(who: Who): { x: number; y: number; r: number };
  draw(who: Who): Record<string, unknown>;
  numbers(who: Who): Record<string, unknown>;
}
declare global {
  interface Window {
    __look: Probe;
  }
}

/**
 * Put in each page before its own scripts: the probe's readers, a record of the mouse and the long animation frames.
 * Times are Event timestamps, the real clock (the build's page runs Playwright's installed clock, which fakes
 * performance.now, Date and requestAnimationFrame but not these), on the same origin as the long-frame entries.
 */
function install() {
  const SEL = {
    mockup: {
      field: ".field",
      day: "#day",
      night: "#night",
      label: "#lab",
      lines: "#day path.cl",
      h1: "#h1",
      line: "#hint",
    },
    build: {
      field: "[data-map-field]",
      day: "[data-map-field] > svg:nth-of-type(1)",
      night: "[data-map-field] > svg:nth-of-type(2)",
      label: "[data-lens-label]",
      lines: "[data-day-tracks] path.animate-map-draw",
      h1: "[data-words] h1",
      line: "[data-hint]",
    },
  } as const;
  const now = () => new Event("t").timeStamp;
  const q = (s: string) => document.querySelector(s);
  let ptr: [number, number] | null = null;
  const lafs: Laf[] = [];
  const marks: Mark[] = [];
  let frames: Frame[] = [];
  let running = false;
  addEventListener(
    "pointermove",
    (e) => {
      ptr = [e.clientX, e.clientY];
    },
    { capture: true, passive: true },
  );
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        const block = (e as PerformanceEntry & { blockingDuration?: number }).blockingDuration ?? 0;
        lafs.push({ start: e.startTime, dur: e.duration, block });
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // no long-animation-frame entries in this browser: none are counted
  }
  const fieldBox = (who: Who) => (q(SEL[who].field) as HTMLElement).getBoundingClientRect();
  const lens = (who: Who) => {
    const night = q(SEL[who].night) as SVGElement | null;
    const m = /circle\(([\d.]+)px at ([\d.-]+)px ([\d.-]+)px\)/.exec(night?.style.clipPath ?? "");
    if (!m) return { x: Number.NaN, y: Number.NaN, r: 0 };
    return { x: Number(m[2]), y: Number(m[3]), r: Number(m[1]) };
  };
  // The build's track list names each track by its round, which is the lens label's data-track
  const listNames = () =>
    Object.fromEntries(
      [...document.querySelectorAll("[data-track-list] button")].map((b) => {
        const m = /^Round (\d+), (.+?): /.exec(b.textContent ?? "");
        return m ? [m[1], m[2]] : ["", ""];
      }),
    ) as Record<string, string>;
  const label = (who: Who, names: Record<string, string>) => {
    const lab = q(SEL[who].label) as HTMLElement | null;
    if (!lab) return { a: 0, n: "" };
    const a = Number(getComputedStyle(lab).opacity);
    if (who === "mockup") return { a, n: q("#ln")?.textContent ?? "" };
    return { a, n: names[lab.dataset.track ?? ""] ?? "" };
  };
  const rect = (el: Element | null) => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
  };
  const median = (v: number[]) => {
    const s = [...v].sort((p, r) => p - r);
    return s.length ? s[s.length >> 1] : 0;
  };
  window.__look = {
    start(who) {
      frames = [];
      running = true;
      const byRound = who === "build" ? listNames() : {};
      const raf = window.requestAnimationFrame.bind(window);
      const tick = () => {
        if (!running) return;
        const fr = fieldBox(who);
        const l = lens(who);
        const lab = label(who, byRound);
        frames.push({
          t: now(),
          x: l.x,
          y: l.y,
          r: l.r,
          a: lab.a,
          n: lab.n,
          px: ptr ? ptr[0] - fr.left : null,
          py: ptr ? ptr[1] - fr.top : null,
          sy: scrollY,
        });
        raf(tick);
      };
      raf(tick);
    },
    mark(name) {
      marks.push({ t: now(), name });
    },
    stop() {
      running = false;
      return { frames, marks, lafs };
    },
    tracks(who, names) {
      const fr = fieldBox(who);
      const lines = [...document.querySelectorAll(SEL[who].lines)];
      let roundOf: (el: Element) => number;
      let nameOf: (round: number) => string;
      if (who === "mockup") {
        // The mockup delays each line by its round times 45ms
        roundOf = (el) => Math.round(Number.parseFloat((el as SVGElement).style.animationDelay) / 45);
        nameOf = (r) => names[String(r)] ?? "";
      } else {
        roundOf = (el) => Number((el as SVGElement).dataset.round ?? 0);
        const byRound = listNames();
        nameOf = (r) => byRound[String(r)] ?? "";
      }
      return lines.map((el) => {
        const b = el.getBoundingClientRect();
        const round = roundOf(el);
        return {
          round,
          name: nameOf(round),
          x: b.x + b.width / 2 - fr.left,
          y: b.y + b.height / 2 - fr.top,
          w: b.width,
          h: b.height,
        };
      });
    },
    field(who) {
      const fr = fieldBox(who);
      return { x: fr.left, y: fr.top };
    },
    lens,
    draw(who) {
      // The lines' own animations, and every animation on the page then, by name
      const lines = [...document.querySelectorAll(SEL[who].lines)];
      const timing = lines.flatMap((el) => el.getAnimations()).map((a) => a.effect?.getTiming());
      const delays = timing.map((t) => Number(t?.delay ?? 0)).sort((p, r) => p - r);
      const steps = delays
        .slice(1)
        .map((d, i) => d - delays[i])
        .filter((s) => s > 0);
      const all: Record<string, { n: number; delays: [number, number]; durations: number[]; easings: string[] }> = {};
      for (const a of document.getAnimations()) {
        const name =
          "animationName" in a
            ? String((a as CSSAnimation).animationName)
            : "transitionProperty" in a
              ? `transition ${(a as CSSTransition).transitionProperty}`
              : "script";
        const t = a.effect?.getTiming();
        const d = Number(t?.delay ?? 0);
        const e = (all[name] ??= { n: 0, delays: [d, d], durations: [], easings: [] });
        e.n++;
        e.delays = [Math.min(e.delays[0], d), Math.max(e.delays[1], d)];
        const dur = Number(t?.duration ?? 0);
        if (!e.durations.includes(dur)) e.durations.push(dur);
        const eas = String(t?.easing ?? "");
        if (!e.easings.includes(eas)) e.easings.push(eas);
      }
      return {
        appearedAt: Math.round(now()),
        lines: lines.length,
        animated: timing.length,
        durations: [...new Set(timing.map((t) => Number(t?.duration ?? 0)))],
        easings: [...new Set(timing.map((t) => String(t?.easing ?? "")))],
        firstDelay: delays[0] ?? 0,
        lastDelay: delays.at(-1) ?? 0,
        step: median(steps),
        lastEnds: Math.max(0, ...timing.map((t) => Number(t?.delay ?? 0) + Number(t?.duration ?? 0))),
        all,
      };
    },
    numbers(who) {
      const S = SEL[who];
      const fr = fieldBox(who);
      const lines = [...document.querySelectorAll(S.lines)];
      const boxes = lines.map((l) => l.getBoundingClientRect());
      const day = q(S.day) as SVGSVGElement;
      // Every stroke on the resting map by colour, at its strength on screen (its own and its groups' opacity)
      const strokes: Record<string, { n: number; strengths: number[]; widths: number[] }> = {};
      for (const el of day.querySelectorAll("path, use")) {
        if (el.closest("defs")) continue;
        const cs = getComputedStyle(el);
        if (!cs.stroke || cs.stroke === "none" || cs.display === "none" || cs.visibility === "hidden") continue;
        let op = Number(cs.strokeOpacity || 1);
        for (let e: Element | null = el; e && e !== day; e = e.parentElement) op *= Number(getComputedStyle(e).opacity || 1);
        if (op < 0.01) continue;
        const ctm = (el as SVGGraphicsElement).getCTM();
        const wpx = Number.parseFloat(cs.strokeWidth) * (ctm ? Math.hypot(ctm.a, ctm.b) : 1);
        const s = (strokes[cs.stroke] ??= { n: 0, strengths: [], widths: [] });
        s.n++;
        const o = Math.round(op * 100) / 100;
        if (s.strengths.length < 10 && !s.strengths.includes(o)) s.strengths.push(o);
        const w = Math.round(wpx * 10) / 10;
        if (s.widths.length < 10 && !s.widths.includes(w)) s.widths.push(w);
      }
      const lab = q(S.label) as HTMLElement | null;
      const words = lab
        ? [...lab.querySelectorAll("*")]
            .filter((e) => e.children.length === 0 && (e.textContent ?? "").trim() && e.getClientRects().length > 0)
            .map((e) => {
              const cs = getComputedStyle(e);
              return `${(e.textContent ?? "").trim().slice(0, 32)} (${cs.fontSize} ${cs.fontWeight} ${cs.fontFamily.split(",")[0]} ${cs.color})`;
            })
        : [];
      const h1 = q(S.h1);
      const lineEl = [...document.querySelectorAll(S.line)].find((e) => e.getBoundingClientRect().width > 0) ?? null;
      const ask = q("#ask") as HTMLElement | null;
      const x0 = Math.min(...boxes.map((b) => b.left));
      const x1 = Math.max(...boxes.map((b) => b.right));
      const y0 = Math.min(...boxes.map((b) => b.top));
      const y1 = Math.max(...boxes.map((b) => b.bottom));
      return {
        viewport: { w: innerWidth, h: innerHeight },
        page: document.documentElement.scrollHeight,
        header: rect(q("header")),
        field: rect(q(S.field)),
        tracks: lines.length,
        trackBox: {
          w: Math.round(median(boxes.map((b) => b.width))),
          h: Math.round(median(boxes.map((b) => b.height))),
          diagonal: Math.round(median(boxes.map((b) => Math.hypot(b.width, b.height)))),
        },
        map: {
          x: Math.round(x0),
          y: Math.round(y0),
          w: Math.round(x1 - x0),
          h: Math.round(y1 - y0),
          share: Math.round((((x1 - x0) * (y1 - y0)) / (innerWidth * innerHeight)) * 100),
        },
        strokes,
        lens: { ...lens(who), fieldTop: Math.round(fr.top) },
        label: words,
        h1: h1 && {
          ...rect(h1),
          size: getComputedStyle(h1).fontSize,
          text: (h1.textContent ?? "").replace(/\s+/g, " ").trim(),
        },
        line: lineEl && {
          ...rect(lineEl),
          size: getComputedStyle(lineEl).fontSize,
          text: lineEl.textContent ?? "",
        },
        ask: ask && {
          ...rect(ask),
          background: getComputedStyle(ask).backgroundColor,
          placeholder: (ask.querySelector("input, textarea") as HTMLInputElement | null)?.placeholder ?? "",
        },
      };
    },
  };
}

/** The mockup, served at a path on the look's own host, with its Google Fonts from the repo's copies. */
async function openMockup(page: Page, info: TestInfo, hash: string) {
  const fonts = path.join(info.project.testDir, "..", "app", "fonts");
  const base = new URL(info.project.use.baseURL ?? "http://127.0.0.1:3100").origin;
  await page.route(
    (url) => url.pathname === "/__reference/mockup.html",
    (route) => route.fulfill({ path: REFERENCE, contentType: "text/html; charset=utf-8" }),
  );
  await page.route(
    (url) => url.hostname === "fonts.googleapis.com",
    (route) =>
      route.fulfill({
        contentType: "text/css",
        body: FONT_FILES.map(
          ([family, weight, file]) =>
            `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url(${base}/__reference/fonts/${file}) format('woff2')}`,
        ).join("\n"),
      }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/__reference/fonts/"),
    (route) => {
      const file = path.basename(new URL(route.request().url()).pathname);
      return route.fulfill({ path: path.join(fonts, file), contentType: "font/woff2" });
    },
  );
  // The mockup's state switch is a mockup control, not part of the page: leave it out
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style");
      s.textContent = ".mock{display:none!important}";
      document.head.append(s);
    });
  });
  await page.goto(`/__reference/mockup.html#${hash}`, { waitUntil: "commit" });
}

// Abu Dhabi's real podium (Dec 6), as the mockup shows it: the saved example was written before the race, so its own is
// made up
const PODIUM = [
  { position: 1, code: "VER", name: "Max Verstappen", team: "Red Bull", teamId: "red_bull", grid: 4 },
  { position: 2, code: "PIA", name: "Oscar Piastri", team: "McLaren", teamId: "mclaren" },
  { position: 3, code: "ANT", name: "Andrea Kimi Antonelli", team: "Mercedes", teamId: "mercedes" },
];

/**
 * The build in a state, as home.look.ts serves it: a saved briefing, its standings, the clock at its moment. The
 * season is the mockup's: all of 2026's results, Abu Dhabi's left out in race week.
 */
async function openBuild(page: Page, info: TestInfo, example: string, at: string) {
  const api = path.join(info.project.testDir, "..", "e2e", "fixtures", "api");
  const standings = path.join(api, "briefing", "standings", `${example}.json`);
  if (existsSync(standings)) {
    await page.route("**/api/v1/standings/*", (route) => route.fulfill({ path: standings }));
  }
  const briefing = JSON.parse(readFileSync(path.join(api, "briefing", `${example}.json`), "utf8"));
  if (briefing.picture.kind === "podium") {
    briefing.picture.podium = PODIUM.map((slot, i) => ({ ...briefing.picture.podium[i], ...slot }));
  }
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ json: briefing }));
  const season = JSON.parse(readFileSync(path.join(api, "seasons-2026-races-final.json"), "utf8"));
  if (briefing.picture.kind === "sessions") season.at(-1).winner = null;
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ json: season }));
  // install, not setFixedTime: the page's motion runs on Date.now and requestAnimationFrame
  await page.clock.install({ time: new Date(at) });
  await page.goto("/", { waitUntil: "commit" });
}

/** The mockup's race names by round, from its own track list. */
function mockupNames(): Record<string, string> {
  const m = /const T=(\[[\s\S]*?\]);\s*const REAL=/.exec(readFileSync(REFERENCE, "utf8"));
  const tracks = m ? (JSON.parse(m[1]) as { r: number; race: string }[]) : [];
  return Object.fromEntries(tracks.map((t) => [String(t.r), t.race]));
}

async function open(page: Page, info: TestInfo, who: Who, state: (typeof STATES)[number]) {
  await page.addInitScript(install);
  if (who === "mockup") await openMockup(page, info, state.name);
  else await openBuild(page, info, state.example, state.at);
  const lines = who === "mockup" ? "#day path.cl" : "[data-day-tracks] path.animate-map-draw";
  await page.locator(lines).first().waitFor({ state: "attached", timeout: 20_000 });
  return Date.now();
}

const MOVING = new Set(["glide", "to-gap", "to-ask", "back", "flick", "scroll-slow", "scroll-fast"]);
const pct = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10 : null;
};

/**
 * The walk's numbers: the lens's lag behind the mouse while it moves, how often its label shows the track under it at
 * full strength, how long a new track's name takes to show, and at each rest how long the lens takes to settle and how
 * far from the mouse it stops ("stuck" is a lens resting away from a mouse resting on the map).
 */
function analyse(run: { frames: Frame[]; marks: Mark[]; lafs: Laf[] }, tracks: Track[]) {
  const { frames, marks, lafs } = run;
  const near = (x: number, y: number) => {
    let best = "";
    let bd = Infinity;
    for (const t of tracks) {
      const d = (t.x - x) ** 2 + (t.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = t.name;
      }
    }
    return best;
  };
  const segOf = (t: number) => {
    let s = "";
    for (const m of marks) if (m.t <= t) s = m.name;
    return s;
  };
  const rows = frames.map((f) => ({
    ...f,
    seg: segOf(f.t),
    near: Number.isFinite(f.x) ? near(f.x, f.y) : "",
    shown: f.a >= 0.99 && f.r > 1,
  }));
  const moving = rows.filter((f) => MOVING.has(f.seg));
  const lag = moving.filter((f) => f.px != null && Number.isFinite(f.x)).map((f) => Math.hypot(f.x - (f.px ?? 0), f.y - (f.py ?? 0)));
  // Each time the track nearest the lens changes while it moves: how long until the label names it at full strength
  const latencies: number[] = [];
  let missed = 0;
  for (let i = 1; i < rows.length; i++) {
    if (!MOVING.has(rows[i].seg) || rows[i].near === rows[i - 1].near || !rows[i].near) continue;
    let j = i;
    while (j < rows.length && rows[j].near === rows[i].near && !(rows[j].shown && rows[j].n === rows[i].near)) j++;
    if (j < rows.length && rows[j].near === rows[i].near) latencies.push(rows[j].t - rows[i].t);
    else missed++;
  }
  // Frames where the lens stood still while the mouse moved on, and sudden changes in its step
  let stalls = 0;
  const jerks: number[] = [];
  for (let i = 2; i < moving.length; i++) {
    const [a, b, c] = [moving[i - 2], moving[i - 1], moving[i]];
    if (a.seg !== c.seg) continue;
    const step = Math.hypot(c.x - b.x, c.y - b.y);
    const before = Math.hypot(b.x - a.x, b.y - a.y);
    const mouse = c.px != null && b.px != null ? Math.hypot(c.px - b.px, (c.py ?? 0) - (b.py ?? 0)) : Math.abs(c.sy - b.sy);
    if (step < 0.3 && mouse > 2) stalls++;
    jerks.push(Math.abs(step - before));
  }
  const rests = marks
    .filter((m) => m.name.startsWith("rest"))
    .map((m) => {
      const seg = rows.filter((f) => f.seg === m.name);
      const last = seg.at(-1);
      // Settled: from this frame on the lens moves under half a pixel a frame
      let k = seg.length - 1;
      while (k > 0 && Math.hypot(seg[k].x - seg[k - 1].x, seg[k].y - seg[k - 1].y) < 0.5) k--;
      return {
        rest: m.name,
        settleMs: seg.length ? Math.round(seg[k].t - m.t) : null,
        lensToMouse:
          last && last.px != null && Number.isFinite(last.x) ? Math.round(Math.hypot(last.x - last.px, last.y - (last.py ?? 0))) : null,
        lensOn: last?.near ?? "",
        mouseOn: last && last.px != null ? near(last.px, last.py ?? 0) : "",
        label: last ? `${last.shown ? "" : "(hidden) "}${last.n}` : "",
        r: last ? Math.round(last.r) : null,
      };
    });
  const t0 = marks[0]?.t ?? 0;
  const t1 = marks.at(-1)?.t ?? Infinity;
  const long = lafs.filter((l) => l.start >= t0 && l.start <= t1 + 2000);
  const gaps = rows.slice(1).map((f, i) => f.t - rows[i].t);
  return {
    frames: rows.length,
    frameMs: pct(gaps, 0.5),
    movingFrames: moving.length,
    lagPx: { median: pct(lag, 0.5), p90: pct(lag, 0.9), max: pct(lag, 1) },
    labelShownWhileMoving: moving.length ? Math.round((moving.filter((f) => f.shown).length / moving.length) * 100) : null,
    labelRightWhileMoving: moving.length
      ? Math.round((moving.filter((f) => f.shown && f.n === f.near).length / moving.length) * 100)
      : null,
    newTrack: { switches: latencies.length + missed, latencyMs: { median: pct(latencies, 0.5), max: pct(latencies, 1) }, neverShown: missed },
    stalls,
    jerkPx: { p90: pct(jerks, 0.9), max: pct(jerks, 1) },
    rests,
    longFrames: { n: long.length, maxMs: long.length ? Math.round(Math.max(...long.map((l) => l.dur))) : 0 },
  };
}

/** Moves the mouse from `a` to `b` at `speed` px/s, in steps about a frame apart, timed by the clock on the wall. */
async function glide(page: Page, a: { x: number; y: number }, b: { x: number; y: number }, speed: number, stopAt = 1) {
  const ms = (Math.hypot(b.x - a.x, b.y - a.y) / speed) * 1000;
  const t0 = Date.now();
  for (;;) {
    const u = Math.min(stopAt, ms > 0 ? (Date.now() - t0) / ms : 1);
    await page.mouse.move(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
    if (u >= stopAt) return;
    await page.waitForTimeout(12);
  }
}

/** Scrolls by the wheel at `speed` px/s for `ms`. */
async function scroll(page: Page, speed: number, ms: number) {
  const t0 = Date.now();
  let last = t0;
  while (Date.now() - t0 < ms) {
    await page.waitForTimeout(14);
    const t = Date.now();
    await page.mouse.wheel(0, (speed * (t - last)) / 1000);
    last = t;
  }
}

/** The tracks in rows, top first, each row left to right (a row: centres within 40% of a track's height). */
function rowsOf(tracks: Track[]) {
  const tall = [...tracks.map((t) => t.h)].sort((a, b) => a - b)[tracks.length >> 1] ?? 100;
  const rows: Track[][] = [];
  for (const t of [...tracks].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].y - t.y) < tall * 0.4) row.push(t);
    else rows.push([t]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x));
}

function md(state: string, size: string, m: Record<string, unknown>, b: Record<string, unknown>) {
  const lines = [`## ${state}, ${size}`, "", "| | mockup | build |", "|---|---|---|"];
  const keys = new Set([...Object.keys(m), ...Object.keys(b)]);
  const cell = (v: unknown) => JSON.stringify(v ?? null).replace(/\|/g, "/").slice(0, 900);
  for (const k of keys) {
    const mv = m[k];
    const bv = b[k];
    if (mv && bv && typeof mv === "object" && typeof bv === "object" && !Array.isArray(mv)) {
      const sub = new Set([...Object.keys(mv as object), ...Object.keys(bv as object)]);
      for (const s of sub) lines.push(`| ${k}.${s} | ${cell((mv as Record<string, unknown>)[s])} | ${cell((bv as Record<string, unknown>)[s])} |`);
    } else lines.push(`| ${k} | ${cell(mv)} | ${cell(bv)} |`);
  }
  return `${lines.join("\n")}\n`;
}

test.beforeEach(async ({ context, baseURL }) => {
  await blockOutside(context, new URL(baseURL ?? "http://127.0.0.1").hostname);
});

for (const state of STATES) {
  for (const who of ["mockup", "build"] as const) {
    test(`${who}, ${state.name}`, async ({ page }, info) => {
      test.setTimeout(90_000);
      const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
      mkdirSync(dir, { recursive: true });
      const names = who === "mockup" ? mockupNames() : {};
      const problems = watch(page);
      const appeared = await open(page, info, who, state);
      const draw = await page.evaluate((w) => window.__look.draw(w), who);
      const shot = (name: string) => page.screenshot({ path: path.join(dir, `${who}-${state.name}-${name}.png`) });
      const wait = appeared + SETTLED_MS - Date.now();
      if (wait > 0) await page.waitForTimeout(wait);
      await shot("settled");
      const numbers = await page.evaluate((w) => window.__look.numbers(w), who);
      const tracks = await page.evaluate(([w, n]) => window.__look.tracks(w, n), [who, names] as const);
      const phone = (info.project.use.viewport?.width ?? 1440) < 760;
      let walk: ReturnType<typeof analyse> | null = null;
      let asked = "";
      if (state.walk) {
        const at = await page.evaluate((w) => window.__look.field(w), who);
        const mark = (name: string) => page.evaluate((n) => window.__look.mark(n), name);
        await page.evaluate((w) => window.__look.start(w), who);
        if (phone) {
          await mark("rest-0");
          await page.waitForTimeout(800);
          await mark("scroll-slow");
          await scroll(page, 500, 2000);
          await mark("rest-1");
          await page.waitForTimeout(1500);
          await mark("scroll-fast");
          await scroll(page, 1300, 1000);
          await mark("rest-2");
          await page.waitForTimeout(1500);
          await mark("end");
        } else {
          const view = (t: Track) => ({ x: at.x + t.x, y: at.y + t.y });
          const rows = rowsOf(tracks);
          const row1 = rows[0];
          const row2 = rows[1] ?? rows[0];
          const pick = (row: Track[], i: number) => row[Math.min(row.length - 1, i)];
          const g1 = pick(row2, 2);
          const g2 = pick(row2, 3);
          const gap = { x: at.x + (g1.x + g2.x) / 2, y: at.y + (g1.y + g2.y) / 2 };
          const askBox = await page.locator("#ask").boundingBox();
          const ask = askBox ? { x: askBox.x + askBox.width / 2, y: askBox.y + askBox.height / 2 } : gap;
          let here = view(pick(row1, 1));
          await page.mouse.move(here.x, here.y);
          await mark("rest-start");
          await page.waitForTimeout(1200);
          await mark("glide");
          for (const i of [2, 3, 4]) {
            const next = view(pick(row1, i));
            await glide(page, here, next, GLIDE);
            here = next;
          }
          await mark("rest-on-track");
          await page.waitForTimeout(1200);
          await mark("to-gap");
          await glide(page, here, gap, GLIDE);
          here = gap;
          await mark("rest-in-gap");
          await page.waitForTimeout(1500);
          await mark("to-ask");
          await glide(page, here, ask, GLIDE);
          here = ask;
          await mark("rest-on-ask");
          await page.waitForTimeout(2000);
          await mark("back");
          const back = view(pick(row1, 1));
          await glide(page, here, back, GLIDE);
          here = back;
          await mark("rest-back");
          await page.waitForTimeout(1000);
          await mark("flick");
          const far = view(pick(row1, 5));
          await glide(page, here, far, FLICK);
          here = far;
          await mark("rest-after-flick");
          await page.waitForTimeout(1200);
          await mark("end");
        }
        const run = await page.evaluate(() => window.__look.stop());
        walk = analyse(run, tracks);
        writeFileSync(path.join(dir, `${who}-${state.name}-frames.json`), JSON.stringify({ tracks, ...run }));
        // A shot while the lens is still on its way, then a click (a tap on a phone) and what it puts in the field
        if (phone) {
          const l = await page.evaluate((w) => window.__look.lens(w), who);
          const f = await page.evaluate((w) => window.__look.field(w), who);
          await page.touchscreen.tap(f.x + l.x, f.y + l.y);
        } else {
          const rows = rowsOf(tracks);
          const a = rows[0][Math.min(rows[0].length - 1, 2)];
          const b = rows[0][Math.min(rows[0].length - 1, 3)];
          await page.mouse.move(at.x + a.x, at.y + a.y);
          await page.waitForTimeout(900);
          await glide(page, { x: at.x + a.x, y: at.y + a.y }, { x: at.x + b.x, y: at.y + b.y }, GLIDE, 0.55);
          await shot("midhover");
          await page.mouse.click(at.x + b.x, at.y + b.y);
        }
        await page.waitForTimeout(800);
        await shot("clicked");
        asked = await page.evaluate(
          () => (document.querySelector("#ask input, #ask textarea") as HTMLInputElement | null)?.value ?? "",
        );
      }
      const result = { who, state: state.name, size: info.project.name, draw, numbers, walk, asked, problems };
      writeFileSync(path.join(dir, `${who}-${state.name}.json`), JSON.stringify(result, null, 2));
      // The build runs second: set its numbers beside the mockup's
      const mockFile = path.join(dir, `mockup-${state.name}.json`);
      if (who === "build" && existsSync(mockFile)) {
        const m = JSON.parse(readFileSync(mockFile, "utf8")) as Record<string, unknown>;
        const flat = (r: Record<string, unknown>) => ({
          ...(r.draw as object),
          ...(r.numbers as object),
          ...(r.walk ? { walk: r.walk } : {}),
          asked: r.asked,
          problems: r.problems,
        });
        writeFileSync(path.join(dir, `compare-${state.name}.md`), md(state.name, info.project.name, flat(m), flat(result)));
      }
    });
  }
}

// The draw as it plays, both pages at 1440 in the off-season: shots at set moments after the tracks appear
for (const who of ["mockup", "build"] as const) {
  test(`${who}, the draw as it plays`, async ({ page }, info) => {
    test.skip(info.project.name !== "w1440", "the filmstrip is shot at 1440 only");
    test.setTimeout(60_000);
    const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
    mkdirSync(dir, { recursive: true });
    const appeared = await open(page, info, who, STATES[0]);
    for (const ms of STRIP) {
      const wait = appeared + ms - Date.now();
      if (wait > 0) await page.waitForTimeout(wait);
      const at = Date.now() - appeared;
      await page.screenshot({ path: path.join(dir, `strip-${who}-${String(ms).padStart(4, "0")}ms-at${at}.png`) });
    }
  });
}
