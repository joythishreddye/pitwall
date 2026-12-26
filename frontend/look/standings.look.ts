import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test, type Page, type TestInfo } from "@playwright/test";
import { blockOutside, OUT, runOf, shoot, shotsDir, watch } from "./kit";

// The Standings page: two whole seasons drawing themselves in, one part-run, one waiting for a race's points and one not
// begun, a hand on the season and on the names, both full lists, and every state with no season to show. A change to the
// page adds what it changes here.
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
  return (what: string) => page.screenshot({ path: path.join(dir, `standings-${name}-${what}.png`) });
}

for (const { name, address } of [
  { name: "2026", address: "/standings" },
  { name: "2021", address: "/standings?season=2021" },
]) {
  test(`standings, ${name}`, async ({ page }, info) => {
    await whole(page, info);
    const problems = watch(page);
    const start = Date.now();
    await page.goto(address, { waitUntil: "commit" });
    await shoot(page, info, `standings-${name}`, start, problems);
  });
}

test("standings, part-run", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-11-25T18:00:00Z"));
  const problems = watch(page);
  const start = Date.now();
  await page.goto("/standings", { waitUntil: "commit" });
  await shoot(page, info, "standings-part-run", start, problems);
});

// Qatar's winner is known and the points it paid aren't yet, for the longest line a race week has
test("standings, a race won and its points to come", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-11-30T12:00:00Z"));
  const races = JSON.parse(readFileSync(path.join(API(info), "seasons-2026-races-final.json"), "utf8")) as { round: number }[];
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ json: races.map((r) => (r.round === 23 ? { ...r, winner: null } : r)) }));
  const problems = watch(page);
  const start = Date.now();
  await page.goto("/standings", { waitUntil: "commit" });
  await shoot(page, info, "standings-points-to-come", start, problems);
});

// A laptop's browser window can be this low: the rows take less
test("standings, in a low window", async ({ page }, info) => {
  test.skip(info.project.name !== "w1440");
  await page.setViewportSize({ width: 1430, height: 813 });
  const shot = shots(page, info, "low");
  await whole(page, info);
  await page.goto("/standings");
  await page.waitForTimeout(3200);
  await shot("1-2026");
  await page.goto("/standings?season=2021");
  await page.waitForTimeout(3200);
  await shot("2-2021");
});

// Under 1280px the way into Compare has no room beside the seasons: it's in the driver's corner
test("standings, in a narrow window", async ({ page }, info) => {
  test.skip(info.project.name !== "w1440");
  const shot = shots(page, info, "narrow");
  await whole(page, info);
  for (const [width, height] of [[1200, 800], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/standings?driver=piastri");
    await page.waitForTimeout(3200);
    await shot(`${width}`);
  }
});

/** The middle of a race's notch on the scale. */
async function notch(page: Page, race: number, of: number) {
  const box = await page.getByRole("slider").boundingBox();
  if (!box) throw new Error("no scale");
  return [box.x + ((race + 0.5) / of) * box.width, box.y + 12] as const;
}

test("standings, by hand", async ({ page }, info) => {
  const shot = shots(page, info, "hand");
  await whole(page, info);
  await page.goto("/standings");
  await page.waitForTimeout(3200);
  await page.mouse.move(...(await notch(page, 22, 23)));
  await page.mouse.down();
  await page.mouse.move(...(await notch(page, 5, 23)), { steps: 40 });
  await shot("1-pulling");
  await page.waitForTimeout(500);
  await page.mouse.up();
  await shot("2-race-6");
  await page.locator('a[data-driver="piastri"]').click();
  await page.waitForTimeout(300);
  await shot("3-piastri");
  await page.getByRole("slider").focus();
  await page.keyboard.press("Home");
  await page.waitForTimeout(500);
  await shot("4-first-race");
});

test("standings, the lists", async ({ page }, info) => {
  const shot = shots(page, info, "list");
  await whole(page, info);
  await page.goto("/standings");
  await page.locator("#list").scrollIntoViewIfNeeded();
  await page.evaluate(() => document.getElementById("list")?.scrollIntoView());
  await page.waitForTimeout(300);
  await shot("1-drivers");
  const weekend = page.locator("#drivers tbody tr:nth-child(3) [data-weekend='5']");
  if (await weekend.isVisible()) {
    await weekend.hover();
    await shot("2-monaco");
    await page.mouse.move(0, 0);
    await page.locator("#drivers th[data-weekend='0']").focus();
    for (let k = 0; k < 5; k++) await page.keyboard.press("ArrowRight");
    await shot("4-by-the-keys");
  }
  const teams = page.getByRole("button", { name: "Teams" });
  if (await teams.isVisible()) {
    await teams.click();
    await shot("3-teams");
  }
});

// Down to the list, into a driver's page, and back
test("standings, back from a driver", async ({ page }, info) => {
  const shot = shots(page, info, "back");
  await whole(page, info);
  await page.goto("/standings");
  await page.getByRole("link", { name: "Full standings" }).click();
  await page.waitForTimeout(500);
  await page.locator("#drivers tbody a").first().click();
  await page.waitForURL("**/drivers/antonelli");
  await page.waitForTimeout(500);
  await page.goBack();
  await page.waitForTimeout(1500);
  await shot("1-the-list");
});

test("standings, nothing to show", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-01-20T18:00:00Z"));
  const shot = shots(page, info, "none");
  await page.route("**/api/v1/standings/2026/table", () => {});
  await page.goto("/standings");
  await page.waitForTimeout(1500);
  await shot("1-loading");
  await page.unroute("**/api/v1/standings/2026/table");
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ status: 503, json: { detail: "down" } }));
  await page.goto("/standings");
  await page.waitForTimeout(1000);
  await shot("2-failed");
  await page.unroute("**/api/v1/standings/2026/table");
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ json: { season: 2026, rounds: [], drivers: [], teams: [] } }));
  await page.goto("/standings");
  await page.waitForTimeout(1000);
  await shot("3-not-begun");
  await page.route("**/api/v1/standings/2031/table", (route) => route.fulfill({ json: { season: 2031, rounds: [], drivers: [], teams: [] } }));
  await page.goto("/standings?season=2031");
  await page.waitForTimeout(1000);
  await shot("4-no-season");
});
