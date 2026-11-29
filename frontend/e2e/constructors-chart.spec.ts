import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The Standings page's Constructors chart draws every team, from the team progression. Before, it summed the drivers'
// chart (its top 5 drivers), so only their teams showed and each team missed any other driver's points (found live on
// 2026-11-28). The team progression is asked for only once the Constructors tab is opened, and fails on its own, with
// its own Retry; opening the tab again also tries again. 2026 after round 21 from the saved fixtures.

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
  const rows = page.locator("div.pointer-events-none.absolute .py-1 > div");
  await expect(rows).toHaveCount(11);
  // each row: its place, the team's name, its points, then what it scored in that round
  for (const [i, team] of table.entries()) {
    const cells = rows.nth(i).locator("span");
    await expect(cells.nth(1)).toHaveText(team.name);
    await expect(cells.nth(2)).toHaveText(String(team.points));
    // the whole name shows, not "CADILLAC F1 T…" (the text holds it either way, so compare the widths)
    const cut = await cells.nth(1).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const past = range.getBoundingClientRect().width - el.getBoundingClientRect().width - 0.01;
      return Math.max(el.scrollWidth - el.clientWidth, past);
    });
    expect(cut, `"${team.name}" is cut short in the tooltip`).toBeLessThanOrEqual(0);
  }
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
