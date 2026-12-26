import { mkdirSync } from "node:fs";
import path from "node:path";
import { test, type Page, type TestInfo } from "@playwright/test";
import { blockOutside, OUT, runOf, shoot, shotsDir, watch } from "./kit";

// The Races page: a whole season drawing itself in, one part-run and one not begun, a hand on the line, and every state
// with no season to draw. A change to the page adds what it changes here.
const API = (info: TestInfo) => path.join(info.project.testDir, "..", "e2e", "fixtures", "api");
const AFTER = "2026-12-12T18:00:00Z";

test.beforeEach(async ({ context, baseURL }) => {
  await blockOutside(context, new URL(baseURL ?? "http://127.0.0.1").hostname);
});

/** 2026 with its last two races run: the saved list is from before them. */
const whole = (page: Page, info: TestInfo) =>
  page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ path: path.join(API(info), "seasons-2026-races-final.json") }));

function shots(page: Page, info: TestInfo, name: string) {
  const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
  mkdirSync(dir, { recursive: true });
  return (what: string) => page.screenshot({ path: path.join(dir, `races-${name}-${what}.png`) });
}

for (const { name, at, address } of [
  { name: "2026", at: AFTER, address: "/races" },
  { name: "2021", at: AFTER, address: "/races?season=2021" },
]) {
  test(`races, ${name}`, async ({ page }, info) => {
    await whole(page, info);
    await page.clock.install({ time: new Date(at) });
    const problems = watch(page);
    const start = Date.now();
    await page.goto(address, { waitUntil: "commit" });
    await shoot(page, info, `races-${name}`, start, problems);
  });
}

// On Abu Dhabi's Wednesday with 21 of 23 run, then the race still to come under the hand, and the season before it began
test("races, part-run", async ({ page }, info) => {
  await page.clock.install({ time: new Date("2026-11-25T18:00:00Z") });
  const problems = watch(page);
  const start = Date.now();
  await page.goto("/races", { waitUntil: "commit" });
  await shoot(page, info, "races-part-run", start, problems);
  const shot = shots(page, info, "part-run");
  await page.locator('[data-race="21"]').focus();
  await shot("next-race");
});

test("races, not begun", async ({ page }, info) => {
  await page.clock.install({ time: new Date("2026-01-20T18:00:00Z") });
  await page.route("**/api/v1/seasons/2026/races", async (route) => {
    const races = (await (await route.fetch()).json()) as object[];
    await route.fulfill({ json: races.map((race) => ({ ...race, winner: null })) });
  });
  await page.goto("/races");
  await page.waitForTimeout(6000);
  await shots(page, info, "not-begun")("6s");
});

// A hand on the line: a race that changed hands often, round a turn, and by the keys to a lap
test("races, by hand", async ({ page }, info) => {
  const shot = shots(page, info, "hand");
  await whole(page, info);
  await page.clock.install({ time: new Date(AFTER) });
  await page.goto("/races");
  await page.waitForTimeout(info.project.use.isMobile ? 5500 : 4800);
  const over = async (race: number, x: number, y: number) => {
    const box = await page.locator(`[data-race="${race}"]`).boundingBox();
    if (!box) throw new Error(`no race ${race}`);
    const at = [box.x + box.width * x, box.y + box.height * y] as const;
    if (info.project.use.hasTouch) await page.touchscreen.tap(...at);
    else await page.mouse.move(...at, { steps: 8 });
    await page.waitForTimeout(250);
  };
  await over(13, 0.4, 0.45);
  await shot("1-monza");
  await over(3, 0.62, 0.45);
  await shot("2-round-4");
  await over(7, 0.5, 0.45);
  await shot("3-round-8");
  await page.locator('[data-race="18"]').focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("Shift+ArrowLeft");
  await shot("4-by-the-keys");
});

test("races, nothing to draw", async ({ page }, info) => {
  const shot = shots(page, info, "none");
  await page.goto("/races?season=2031");
  await page.waitForTimeout(1200);
  await shot("1-no-season");
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ status: 503, json: { detail: "down" } }));
  await page.goto("/races");
  await page.waitForTimeout(1200);
  await shot("2-races-failed");
  await page.unroute("**/api/v1/seasons/2026/races");
  await whole(page, info);
  await page.route("**/races/lines/2026", (route) => route.fulfill({ status: 500, body: "" }));
  await page.goto("/races");
  await page.waitForTimeout(6000);
  await shot("3-laps-failed");
});
