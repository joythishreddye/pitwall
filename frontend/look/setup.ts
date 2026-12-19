import { mkdirSync } from "node:fs";
import path from "node:path";
import { OUT, reserveRun } from "./kit";

/**
 * Playwright's global setup for `npm run look` (look.config.ts; Playwright needs it as the default export). Playwright
 * runs it once, after the look's server has started and before any shot. It makes this run's folder (look/kit.ts
 * reserveRun), a folder no other run gets, so every shot and .json of the run lands there, and says where it is.
 */
export default function setup() {
  mkdirSync(OUT, { recursive: true });
  process.env.LOOK_RUN = reserveRun(OUT, new Date());
  console.log(`look: this run's shots go to ${path.join(OUT, process.env.LOOK_RUN)}`);
}
