import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BrowserContext, Page, TestInfo } from "@playwright/test";

/**
 * Where the looks go, from LOOK_OUT: look-shots/ in the OS temp folder `tmp` when it's unset or blank, the folder it
 * names inside `tmp` when it's relative, and the folder itself only when it's absolute. A relative LOOK_OUT that
 * climbs out of `tmp` ("../shots") stops the look, so only an absolute one can put shots anywhere else.
 */
export function outFrom(lookOut: string | undefined, tmp: string): string {
  const asked = lookOut?.trim() || "look-shots";
  if (path.isAbsolute(asked)) return path.resolve(asked);
  const out = path.resolve(tmp, asked);
  const fromTmp = path.relative(path.resolve(tmp), out);
  if (fromTmp === ".." || fromTmp.startsWith(`..${path.sep}`) || path.isAbsolute(fromTmp)) {
    throw new Error(`look: LOOK_OUT "${asked}" climbs out of the temp folder ${tmp}; name a folder inside it, or an absolute path`);
  }
  return out;
}

/** Where this look's shots go (outFrom). */
export const OUT = outFrom(process.env.LOOK_OUT, os.tmpdir());

/**
 * A run's name: when its shots began (look/setup.ts, after the look's build and its server's start), in UTC to the
 * second, as a folder name ("2026-12-19T22-05-03Z"). Names sort by start, so the newest folder is the latest look.
 */
export function runName(start: Date): string {
  return `${start.toISOString().slice(0, 19).replace(/:/g, "-")}Z`;
}

/** Makes one folder and fails if it's already there, as mkdirSync without `recursive` does (EEXIST). */
export type MakeFolder = (dir: string) => void;

/**
 * Makes this run's folder inside `out`, which must exist, and returns its name: runName(start), or that name with
 * "-2", "-3" and so on after it when a folder of the name is already there, such as another look's that began in the
 * same second. Making a folder that's already there fails, so no two runs ever get the same one. `make` is for tests.
 */
export function reserveRun(out: string, start: Date, make: MakeFolder = (dir) => mkdirSync(dir)): string {
  const base = runName(start);
  for (let n = 1; n <= 1000; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    try {
      make(path.join(out, name));
      return name;
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
    }
  }
  throw new Error(`look: ${out} already holds 1000 folders named ${base}`);
}

/**
 * Where one run's shots and .json files go at one window size. Each run has a folder of its own, so nothing from an
 * older or stalled run, a run with another LOOK_AT or a look in another worktree sits beside this run's.
 */
export function shotsDir(out: string, run: string, project: string): string {
  return path.join(out, run, project);
}

/**
 * This run's name: LOOK_RUN, which look/setup.ts sets once before any shot, after making the run's folder. Without it
 * the shots aren't running under look.config.ts and no folder was made for them, so stop and say how to run the look.
 */
export function runOf(named: string | undefined): string {
  const name = named?.trim();
  if (!name) throw new Error("look: LOOK_RUN isn't set, so this run has no folder; run the look with `npm run look`");
  return name;
}

/** The default moments: the entrance, its middle and the page once it has settled. */
export const DEFAULT_MOMENTS: readonly number[] = [0.5, 2, 6];

/**
 * Seconds after the page starts loading to take a shot, from a comma list like LOOK_AT's ("0.5,2,6"). An unset or
 * empty list, or one with no valid number in it, gives the default moments, so the settled page is always shot.
 */
export function momentsFrom(list: string | undefined): number[] {
  const asked = (list ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map(Number)
    .filter((s) => Number.isFinite(s) && s >= 0)
    .sort((a, b) => a - b);
  return asked.length > 0 ? asked : [...DEFAULT_MOMENTS];
}

/**
 * When the shots are taken, from LOOK_AT. The UI gate's motion-on shots catch only the entrance, and its baselines
 * run with reduced motion, so neither shows the settled page with motion on, the way he sees it.
 */
export const MOMENTS = momentsFrom(process.env.LOOK_AT);

/** Whether a request or WebSocket leaves this machine: http, https, ws or wss to any host but the look's own. */
export function isOutside(url: URL, host: string): boolean {
  return /^(?:https?|wss?):$/.test(url.protocol) && url.hostname !== host;
}

/**
 * Nothing reaches the network beyond this machine (as in the e2e suite): requests to another host are aborted and
 * WebSockets to one are closed before they connect. Service workers, which these routes can't see, are blocked in
 * look.config.ts.
 */
export async function blockOutside(context: BrowserContext, host: string) {
  await context.route((url) => isOutside(url, host), (route) => route.abort("blockedbyclient"));
  await context.routeWebSocket((url) => isOutside(url, host), (ws) => ws.close());
}

/** Collects what a visitor would notice that a picture can't show: console errors, failed loads, error answers. */
export function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`load failed: ${r.url()} (${r.failure()?.errorText ?? "?"})`));
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  return problems;
}

/**
 * Shoots the page at each moment after `start` (Date.now() just before the page was opened), then once at full
 * length, and writes the shots' paths, the problems and any sideways scroll to <name>.json beside them, in this run's
 * own folder. LOOK_RUN is read when the shot is taken, so it's always the name look/setup.ts gave this run.
 */
export async function shoot(page: Page, info: TestInfo, name: string, start: number, problems: string[]) {
  const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
  mkdirSync(dir, { recursive: true });
  const shots: string[] = [];
  for (const s of MOMENTS) {
    const wait = start + s * 1000 - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    const file = path.join(dir, `${name}-${s}s.png`);
    await page.screenshot({ path: file });
    shots.push(file);
  }
  const full = path.join(dir, `${name}-full.png`);
  await page.screenshot({ path: full, fullPage: true });
  shots.push(full);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  if (sideways > 0) problems.push(`scrolls sideways by ${sideways}px`);
  writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ shots, problems }, null, 2));
}
