import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

// The Standings page's Constructors chart draws every team, from the team progression. Before, it summed the drivers'
// chart (its top 5 drivers), so only their teams showed and each team missed any other driver's points (found live on
// 2026-11-28). The team progression is asked for only once the Constructors tab is opened, and fails on its own, with
// its own Retry; opening the tab again also tries again. 2026 after round 21 from the saved fixtures.
// The tooltip tests hover the drivers' chart too: it shares the tooltip.

const TEAMS = "**/api/v1/standings/2026/constructor-progression";
const CHART = 'svg[aria-label="Championship points progression"]';

let errors: string[] = [];
// the browser logs a failed request as a console error; one test fails the team progression on purpose
const FAILED_ON_PURPOSE = /\/api\/v1\/standings\/2026\/constructor-progression$/;
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    if (msg.text().startsWith("Failed to load resource") && FAILED_ON_PURPOSE.test(msg.location().url)) return;
    errors.push(msg.text());
  });
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

async function saved(file: string) {
  return JSON.parse(await readFile(path.join(test.info().project.testDir, "fixtures/api", file), "utf8"));
}

test("the Constructors chart has a line for every team, asked for only once its tab is opened", async ({ page }) => {
  let calls = 0;
  page.on("request", (req) => {
    if (FAILED_ON_PURPOSE.test(new URL(req.url()).pathname)) calls += 1;
  });
  await page.goto("/standings");
  await expect(page.locator(CHART)).toBeVisible();
  await expect(page.locator("a.standings-row-driver")).toHaveCount(25);
  expect(calls).toBe(0);

  await page.getByRole("tab", { name: "constructors" }).click();
  await expect(page.locator(".standings-row-constructor")).toHaveCount(11);
  // one legend button per team, named as the table names them
  const standings = await saved("standings-2026.json");
  const names: string[] = standings.constructor_standings.map((c: { name: string }) => c.name);
  await expect(page.getByRole("button", { name: /^Hide / })).toHaveCount(11);
  for (const name of names) {
    await expect(page.getByRole("button", { name: `Hide ${name}`, exact: true })).toBeVisible();
  }
  expect(calls).toBe(1);
});

/** Fails the test when the text in `cell` is cut short ("CADILLAC F1 T…"): its text holds the whole name either way,
 * so this compares the text's own width with its box's. */
async function expectWhole(cell: Locator, name: string) {
  const cut = await cell.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const past = range.getBoundingClientRect().width - el.getBoundingClientRect().width - 0.01;
    return Math.max(el.scrollWidth - el.clientWidth, past);
  });
  expect(cut, `"${name}" is cut short in the tooltip`).toBeLessThanOrEqual(0);
}

// the tooltip box (the sidebar's active-row marker is pointer-events-none and absolute too) and its rows
const TOOLTIP = "div.pointer-events-none.absolute:has(.py-1)";
const ROWS = `${TOOLTIP} .py-1 > div`;

test("each team's line ends on its points in the table", async ({ page }) => {
  const standings = await saved("standings-2026.json");
  const table: { name: string; points: number }[] = standings.constructor_standings;
  await page.goto("/standings");
  await page.getByRole("tab", { name: "constructors" }).click();
  await expect(page.getByRole("button", { name: /^Hide / })).toHaveCount(11);

  // the tooltip at the chart's right edge is the last round, every team in order of points (hover scrolls the chart,
  // below the table, into view first)
  const chart = page.locator(CHART);
  const box = (await chart.boundingBox())!;
  await chart.hover({ position: { x: box.width - 2, y: box.height / 2 } });
  const rows = page.locator(ROWS);
  await expect(rows).toHaveCount(11);
  // each row: its place, the team's name, its points, then what it scored in that round
  for (const [i, team] of table.entries()) {
    const cells = rows.nth(i).locator("span");
    await expect(cells.nth(1)).toHaveText(team.name);
    await expect(cells.nth(2)).toHaveText(String(team.points));
    await expectWhole(cells.nth(1), team.name);
  }
});

/** Hovers the chart at `at` of its width; the tooltip then shows `rows` whole names and stays inside the chart. */
async function hoverInside(page: Page, at: number, rows: number) {
  const chart = page.locator(CHART);
  const box = (await chart.boundingBox())!;
  await chart.hover({ position: { x: box.width * at, y: box.height / 2 } });
  const shown = page.locator(ROWS);
  await expect(shown).toHaveCount(rows);
  for (const i of Array.from({ length: rows }, (_, n) => n)) {
    const name = shown.nth(i).locator("span").nth(1);
    await expectWhole(name, (await name.textContent()) ?? "");
  }
  // inside the chart's own width, with the page scrolled as the hover left it
  const now = (await chart.boundingBox())!;
  const tip = (await page.locator(TOOLTIP).boundingBox())!;
  expect(tip.x, `the tooltip at ${at} starts left of the chart`).toBeGreaterThanOrEqual(now.x - 0.5);
  expect(tip.x + tip.width, `the tooltip at ${at} ends past the chart`).toBeLessThanOrEqual(now.x + now.width + 0.5);
}

test("mid-chart, the tooltip stays inside the chart and shows every team's whole name", async ({ page }) => {
  await page.goto("/standings");
  await page.getByRole("tab", { name: "constructors" }).click();
  await expect(page.getByRole("button", { name: /^Hide / })).toHaveCount(11);
  // either side of the middle: on a phone neither side of the cursor has room for the tooltip, so it ran past the
  // chart's edge, off the screen; it sits against the far edge now
  await hoverInside(page, 0.45, 11);
  await hoverInside(page, 0.55, 11);
});

test("the drivers' tooltip stays inside the chart either side of the middle", async ({ page }) => {
  await page.goto("/standings");
  await expect(page.locator("a.standings-row-driver")).toHaveCount(25);
  await hoverInside(page, 0.45, 5);
  await hoverInside(page, 0.55, 5);
});

test("a tooltip with room beside the cursor opens there, judged by its own width", async ({ page }) => {
  await page.goto("/standings");
  await expect(page.locator("a.standings-row-driver")).toHaveCount(25);
  const chart = page.locator(CHART);
  const tip = page.locator(TOOLTIP);
  const box = (await chart.boundingBox())!;
  const y = box.height / 2;
  // its own width, from a hover at the last round
  await chart.hover({ position: { x: box.width - 2, y } });
  await expect(page.locator(ROWS)).toHaveCount(5);
  const width = (await tip.boundingBox())!.width;
  // in the right half, with 10 px more than that width left of the cursor: short of the 200 px the drivers' tooltip
  // may grow to, so on a phone the old check sent it to the chart's left edge, away from the round it describes
  const x = Math.max(box.width / 2 + 1, width + 24);
  await chart.hover({ position: { x, y } });
  await chart.hover({ position: { x: x + 1, y } });
  const now = (await chart.boundingBox())!;
  const shown = (await tip.boundingBox())!;
  // its right edge 14 px left of the cursor
  expect(Math.abs(shown.x + shown.width - (now.x + x + 1 - 14))).toBeLessThanOrEqual(1.5);
});

/** Fails the first call for every team's progression with a 503, then serves the saved one; returns the call count. */
async function failFirst(page: Page) {
  const body = await saved("standings-2026-constructor-progression.json");
  const calls = { n: 0 };
  await page.route(TEAMS, async (route) => {
    calls.n += 1;
    if (calls.n > 1) return route.fulfill({ json: body });
    await route.fulfill({ status: 503, json: { detail: "busy" } });
  });
  return calls;
}

test("a failed team chart load says so and retries", async ({ page }) => {
  const calls = await failFirst(page);
  await page.goto("/standings");
  await page.getByRole("tab", { name: "constructors" }).click();
  await expect(page.locator(".standings-row-constructor")).toHaveCount(11);
  await expect(page.getByText("Couldn't load the championship chart.")).toBeVisible();
  await expect(page.locator(CHART)).toHaveCount(0);

  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: /^Hide / })).toHaveCount(11);
  await expect(page.getByText("Couldn't load the championship chart.")).toHaveCount(0);
  expect(calls.n).toBe(2);
});

test("a failed team chart leaves the drivers' chart alone, and opening its tab again tries again", async ({ page }) => {
  const calls = await failFirst(page);
  await page.goto("/standings");
  await page.getByRole("tab", { name: "constructors" }).click();
  await expect(page.getByText("Couldn't load the championship chart.")).toBeVisible();

  // the drivers' chart still draws from its own data
  await page.getByRole("tab", { name: "drivers" }).click();
  await expect(page.locator(CHART)).toBeVisible();
  await expect(page.getByText("Couldn't load the championship chart.")).toHaveCount(0);

  await page.getByRole("tab", { name: "constructors" }).click();
  await expect(page.getByRole("button", { name: /^Hide / })).toHaveCount(11);
  await expect(page.getByText("Couldn't load the championship chart.")).toHaveCount(0);
  expect(calls.n).toBe(2);
});
