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

// A track clicked or tapped: its answer comes in and the lens stays on it while the mouse goes to the box. Then the ask
// box in use, the answer put away, the lens past the tracks (empty) and over the headline, an answer over its own track,
// and the lens under the top bar: on a track beside its links, with the mouse on one of them, and by the wordmark
test("home, asking", async ({ page }, info) => {
  const api = path.join(info.project.testDir, "..", "e2e", "fixtures", "api");
  const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
  mkdirSync(dir, { recursive: true });
  const shot = (name: string) => page.screenshot({ path: path.join(dir, `home-asking-${name}.png`) });
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(api, "briefing", "after-race-abu-dhabi.json") }),
  );
  // The whole season's results, so the last row's tracks have their saved answers too
  await page.route("**/api/v1/seasons/2026/races**", (route) =>
    route.fulfill({ path: path.join(api, "seasons-2026-races-final.json") }),
  );
  await page.clock.install({ time: new Date("2026-12-06T18:00:00Z") });
  await page.goto("/");
  await page.waitForTimeout(3500);
  const touch = info.project.use.hasTouch;
  // The parked race is first in a phone's column, so round 1 is the one under it
  const track = page.getByRole("button", { name: touch ? /^Round 1, / : /^Round 5, / });
  const at = await track.evaluate((el) => {
    const { left, top } = el.getBoundingClientRect();
    return { x: left, y: top };
  });
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(250);
  await shot("1-clicked");
  await page.waitForTimeout(2500);
  await page.getByRole("textbox").click();
  await page.waitForTimeout(1000);
  await shot("2-answered");
  await page.keyboard.press("Tab");
  await shot("3-ask-by-tab");
  await page.getByRole("button", { name: "Hide the answer" }).click();
  await page.waitForTimeout(500);
  if (touch) return;
  const box = await page.locator("#ask").boundingBox();
  const head = await page.getByRole("heading", { level: 1 }).boundingBox();
  if (!box || !head) throw new Error("no ask box or headline");
  await page.mouse.move(box.x + 200, box.y - 90, { steps: 20 });
  await page.waitForTimeout(1200);
  await shot("4-past-the-tracks");
  await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2, { steps: 20 });
  await page.waitForTimeout(1200);
  await shot("5-over-the-headline");
  // A track by the box: its answer opens over it, as a chat box does
  const last = await page.getByRole("button", { name: /^Round 22, / }).evaluate((el) => {
    const { left, top } = el.getBoundingClientRect();
    return { x: left, y: top };
  });
  await page.mouse.click(last.x, last.y);
  await page.waitForTimeout(3000);
  await shot("6-answer-over-its-track");
  await page.getByRole("button", { name: "Hide the answer" }).click();
  // The top row's last track is under the links, its first under the wordmark
  const row = await page.locator("[data-track-list] button").evaluateAll((all) => {
    const at = all.map((el) => ({ x: el.getBoundingClientRect().left, y: el.getBoundingClientRect().top }));
    return at.filter((t) => Math.abs(t.y - at[0].y) < 40);
  });
  await page.mouse.move(row[row.length - 1].x, row[row.length - 1].y, { steps: 20 });
  await page.waitForTimeout(1200);
  await shot("7-under-the-links");
  await page.getByRole("link", { name: "Races", exact: true }).hover();
  // After a race the lens goes back to it a second later
  await page.waitForTimeout(600);
  await shot("8-on-a-link");
  await page.mouse.move(row[0].x, row[0].y, { steps: 20 });
  await page.waitForTimeout(1200);
  await shot("9-by-the-wordmark");
});
