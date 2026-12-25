import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// `npm run look`: a page as a visitor sees it, checked before a change to it ships. These are
// shots, not tests: each look/*.look.ts opens a page in its states and saves what it shows at set moments after load,
// with motion on, at a large desktop window first. It serves the fixture build with e2e/serve.mjs, as the e2e suite does, and
// Playwright starts and stops that server. look/guard.mjs runs first and refuses when another Playwright browser or
// a server on these ports is up, so one server and one headless browser run at a time. look/setup.ts names each run,
// so its shots land in a folder of their own.
const PORT = 3100;
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  globalSetup: "./look/setup.ts",
  testDir: "./look",
  testMatch: "*.look.ts",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  globalTimeout: 10 * 60_000,
  reporter: "line",
  outputDir: path.join(os.tmpdir(), "look-results"),
  use: {
    baseURL,
    headless: true,
    reducedMotion: "no-preference",
    timezoneId: "America/Los_Angeles",
    // A service worker's requests skip the routes that keep the look off the network (look/kit.ts blockOutside)
    serviceWorkers: "block",
  },
  projects: [
    // A large desktop window first, then a common laptop, a tablet and a phone
    { name: "w1910", use: { viewport: { width: 1910, height: 950 } } },
    { name: "w1440", use: { viewport: { width: 1440, height: 900 } } },
    // A tablet held upright: the homepage's middle layout (760px to 1100px)
    { name: "w768", use: { viewport: { width: 768, height: 1024 } } },
    { name: "w390", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: "npm run start:e2e",
    url: baseURL,
    reuseExistingServer: false,
    env: { PORT: String(PORT) },
    timeout: 60_000,
  },
});
