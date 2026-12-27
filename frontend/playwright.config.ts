import { defineConfig } from "@playwright/test";

// The e2e suite. It runs against the build from `pnpm build:e2e`, served by
// `e2e/serve.mjs` with the fixture API, so no test reaches the production API, the chat or OpenF1.
// A script that starts that server itself passes VERIFY_BASE_URL. Otherwise webServer starts it, and never reuses
// a server already on the port: that one could be a normal build that calls the production API.
const PORT = 3100;
const baseURL = process.env.VERIFY_BASE_URL ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.spec.ts",
  // Every test opens its own page and nothing it asks for is kept between tests (the fixture API only reads files), so
  // any test may run beside any other. Three at a time take a third of the time; a fourth gains little on 8 GB.
  // With --workers=1 the order is the same as without this.
  fullyParallel: true,
  workers: 3,
  retries: 0,
  expect: {
    toHaveScreenshot: {
      // From the tokens: the closest pair, f1-dark-3 #252525 and f1-grid #2B2B2B, is 6 luma levels apart.
      // pixelmatch flags a pure-luma shift above about 264 x threshold levels, so 0.01 catches shifts above
      // ~2.6 levels (2.3x margin on that pair). Playwright's default 0.2 lets shifts up to ~53 levels through.
      threshold: 0.01,
    },
  },
  use: {
    baseURL,
    // Recorded for every test, kept only for one that failed: a passing run's 985 videos are about 190 MB.
    video: "retain-on-failure",
    // GSAP entrances check prefers-reduced-motion, so screenshots catch the settled page.
    reducedMotion: "reduce",
    // Chrome repaints only the part of a tile that changed, and at the join a soft edge can keep a trace of what was
    // there before: 9 pixels, 4 shades off, in up to 1 tablet picture in 10. Repainting whole tiles gives the same
    // picture every time (0 of 100 off, against 8 of 100 without).
    launchOptions: { args: ["--disable-partial-raster"] },
  },
  projects: [
    { name: "w1440", use: { viewport: { width: 1440, height: 900 } } },
    { name: "w768", use: { viewport: { width: 768, height: 900 } } },
    { name: "w390", use: { viewport: { width: 390, height: 900 } } },
    // The narrowest phone (a bug showed only at 360). Homepage only. Its screenshot
    // assertions are skipped, since no baseline is approved at this width; every other assertion runs.
    {
      name: "w360",
      testMatch: "home.spec.ts",
      ignoreSnapshots: true,
      use: { viewport: { width: 360, height: 780 } },
    },
  ],
  ...(process.env.VERIFY_BASE_URL
    ? {}
    : {
        webServer: {
          command: "npm run start:e2e",
          url: baseURL,
          reuseExistingServer: false,
          env: { PORT: String(PORT) },
          timeout: 60_000,
        },
      }),
});
