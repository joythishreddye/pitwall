import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { blockOutside, OUT, runOf, shoot, shotsDir, watch } from "./kit";

// The homepage in its three states, served as e2e/home.spec.ts serves them: one saved briefing example from
// e2e/fixtures/api/briefing/, its standings when saved, and the clock started at the example's moment (time runs, so the motion plays). A change to the
// homepage adds what it changes here (a hover, a click, an answer), so Claude sees it before Joythish does.
const STATES = [
  { name: "off-season", example: "off-season-2026", at: "2026-12-09T13:00:00Z" },
  { name: "race-week", example: "race-week-abu-dhabi", at: "2026-12-02T16:00:00Z" },
  { name: "after-race", example: "after-race-abu-dhabi", at: "2026-12-06T18:00:00Z" },
];

// Nothing reaches the network beyond this machine (as in the e2e suite)
test.beforeEach(async ({ context, baseURL }) => {
  await blockOutside(context, new URL(baseURL ?? "http://127.0.0.1").hostname);
});

for (const { name, example, at } of STATES) {
  test(`home, ${name}`, async ({ page }, info) => {
    const api = path.join(info.project.testDir, "..", "e2e", "fixtures", "api");
    const standings = path.join(api, "briefing", "standings", `${example}.json`);
    if (existsSync(standings)) {
      await page.route("**/api/v1/standings/*", (route) => route.fulfill({ path: standings }));
    }
    await page.route("**/api/v1/briefing**", (route) =>
      route.fulfill({ path: path.join(api, "briefing", `${example}.json`) }),
    );
    // install, not setFixedTime: GSAP times its motion with Date.now, which a fixed clock stops.
    await page.clock.install({ time: new Date(at) });
    const problems = watch(page);
    const start = Date.now();
    await page.goto("/", { waitUntil: "commit" });
    await shoot(page, info, `home-${name}`, start, problems);
  });
}

// A track beside the lens's own, clicked or tapped, then the ask box in use: the ring round the field and Ask while
// either has the focus, and Ask's own line for the keyboard
test("home, asking", async ({ page }, info) => {
  const api = path.join(info.project.testDir, "..", "e2e", "fixtures", "api");
  const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
  mkdirSync(dir, { recursive: true });
  const shot = (name: string) => page.screenshot({ path: path.join(dir, `home-asking-${name}.png`) });
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(api, "briefing", "after-race-abu-dhabi.json") }),
  );
  await page.clock.install({ time: new Date("2026-12-06T18:00:00Z") });
  await page.goto("/");
  await page.waitForTimeout(3500);
  // The parked race is first in a phone's column, so round 1 is the one under it
  const track = page.getByRole("button", { name: info.project.use.hasTouch ? /^Round 1, / : /^Round 2, / });
  const at = await track.evaluate((el) => {
    const { left, top } = el.getBoundingClientRect();
    return { x: left, y: top };
  });
  if (info.project.use.hasTouch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(1500);
  await shot("1-track");
  await page.getByRole("textbox").click();
  await shot("2-field");
  await page.keyboard.press("Tab");
  await shot("3-ask-by-tab");
});
