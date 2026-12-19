import path from "node:path";
import { OUT, runName } from "./kit";

/**
 * Playwright's global setup for `npm run look` (look.config.ts; Playwright needs it as the default export). It names
 * the run once, before any shot, so every shot and .json of this run lands in a folder of its own (look/kit.ts
 * shotsDir), and says where that folder is.
 */
export default function setup() {
  process.env.LOOK_RUN = runName(new Date());
  console.log(`look: this run's shots go to ${path.join(OUT, process.env.LOOK_RUN)}`);
}
