import { mkdirSync } from "node:fs";
import path from "node:path";
import { test, type Page, type TestInfo } from "@playwright/test";
import { blockOutside, OUT, runOf, shoot, shotsDir, watch } from "./kit";

// The Compare page: the scales drawing themselves for this season and an old one, a season part-run, a hand on the dial and
// on the rail, and every state with nothing to weigh. A change to the page adds what it changes here.
const API = (info: TestInfo) => path.join(info.project.testDir, "..", "e2e", "fixtures", "api");

test.beforeEach(async ({ context, baseURL }) => {
  await blockOutside(context, new URL(baseURL ?? "http://127.0.0.1").hostname);
});

/** 2026 with its last two races run: the saved season is from before them. */
async function whole(page: Page, info: TestInfo) {
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ path: path.join(API(info), "seasons-2026-races-final.json") }));
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ path: path.join(API(info), "standings-2026-table-final.json") }));
}

function shots(page: Page, info: TestInfo, name: string) {
  const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
  mkdirSync(dir, { recursive: true });
  return (what: string) => page.screenshot({ path: path.join(dir, `compare-${name}-${what}.png`) });
}

/** The scales have come to rest. They start to move a frame or two after what set them off. */
async function still(page: Page) {
  await page.getByRole("slider").waitFor();
  await page.waitForTimeout(200);
  await page.waitForFunction(() => !document.querySelector("[data-moving]"), null, { timeout: 15_000 });
}

for (const { name, address } of [
  { name: "2026", address: "/compare" },
  { name: "2021", address: "/compare?season=2021&drivers=max_verstappen,hamilton" },
]) {
  test(`compare, ${name}`, async ({ page }, info) => {
    await whole(page, info);
    const problems = watch(page);
    const start = Date.now();
    await page.goto(address, { waitUntil: "commit" });
    await shoot(page, info, `compare-${name}`, start, problems);
  });
}

test("compare, part-run", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-11-25T18:00:00Z"));
  const shot = shots(page, info, "part-run");
  await page.goto("/compare?season=2026&drivers=norris,hamilton");
  await still(page);
  await shot("1");
});

// A laptop's browser window can be this low: the scales take less
test("compare, in a low window", async ({ page }, info) => {
  test.skip(info.project.name !== "w1440");
  await page.setViewportSize({ width: 1430, height: 813 });
  const shot = shots(page, info, "low");
  await whole(page, info);
  await page.goto("/compare");
  await still(page);
  await shot("1-2026");
});

test("compare, by hand", async ({ page }, info) => {
  const shot = shots(page, info, "hand");
  await whole(page, info);
  await page.goto("/compare");
  await still(page);
  const dial = await page.getByRole("slider").boundingBox();
  if (!dial) throw new Error("no dial");
  const middle = dial.x + dial.width / 2;
  await page.mouse.move(middle, dial.y + dial.height * 0.9);
  await page.mouse.move(middle, dial.y + dial.height * 0.45, { steps: 30 });
  await page.waitForTimeout(600);
  await shot("1-half-way");
  await page.mouse.move(2, 2);
  await still(page);
  // Two taps on the rail: the first asks for one more
  const { x, y, width, height } = (await page.locator('a[data-i="4"]').boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await still(page);
  await shot("2-one-picked");
  const second = (await page.locator('a[data-i="5"]').boundingBox())!;
  await page.mouse.click(second.x + second.width / 2, second.y + second.height / 2);
  await page.waitForTimeout(350);
  await shot("3-on-its-way");
  await page.mouse.move(2, 2);
  await still(page);
  await shot("4-two-picked");
  await page.locator('[data-side="1"]').click();
  await shot("5-a-side-pressed");
});

test("compare, nothing to weigh", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-01-20T18:00:00Z"));
  const shot = shots(page, info, "none");
  await page.route("**/api/v1/standings/2026/table", () => {});
  await page.goto("/compare");
  await page.waitForTimeout(2500);
  await shot("1-loading");
  await page.unroute("**/api/v1/standings/2026/table");
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ status: 503, json: { detail: "down" } }));
  await page.goto("/compare");
  await page.waitForTimeout(2500);
  await shot("2-failed");
  await page.unroute("**/api/v1/standings/2026/table");
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ json: { season: 2026, rounds: [], drivers: [], teams: [] } }));
  await page.goto("/compare");
  await page.waitForTimeout(2500);
  await shot("3-not-begun");
  await page.route("**/api/v1/standings/2012/table", (route) => route.fulfill({ json: { season: 2012, rounds: [], drivers: [], teams: [] } }));
  await page.route("**/api/v1/seasons/2012/races", (route) => route.fulfill({ status: 404, json: { detail: "Not Found" } }));
  await page.goto("/compare?season=2012");
  await page.waitForTimeout(2500);
  await shot("4-no-such-season");
});
