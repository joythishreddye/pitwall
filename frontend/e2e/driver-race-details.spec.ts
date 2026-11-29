import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Small things the live-site check found on the race and driver pages (2026-11-28):
// - a race page's breadcrumb ended in its id ("194"); it names the race now, and a driver's ref reads as words;
// - every driver with no finishing place read DNF: one who didn't start reads DNS now (DSQ, NC and DNQ likewise);
// - on a driver's page a retirement read as a finishing place (P21, with a lost-places number), since the API gives
//   retirements a position too; it reads DNF now;
// - September read "Sept" (the browser's en-GB month), the only four-letter month;
// - a driver's career numbers start in 2018, PitWall's first season, with nothing to say so (Hamilton's 44 wins).
// From the saved fixtures: Brazil 2026 (193: Bottas didn't start, Stroll retired) and Antonelli's 2026.

let errors: string[] = [];
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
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

const crumb = (page: Page) => page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]');

/** Seasons as production holds them (2018 to 2026); the saved list has 2025 and 2026 only. */
async function allSeasons(page: Page) {
  const seasons = Array.from({ length: 9 }, (_, i) => ({ year: 2026 - i, race_count: 22 }));
  await page.route("**/api/v1/seasons", (route) => route.fulfill({ json: seasons }));
}

test("a race page's breadcrumb names the race", async ({ page }) => {
  await page.goto("/races/193");
  await expect(crumb(page)).toHaveText("BRAZILIAN GRAND PRIX");
});

test("a driver's breadcrumb reads his ref as words", async ({ page }) => {
  const profile = await saved("drivers-antonelli.json");
  const results = await saved("drivers-antonelli-results-2026.json");
  await page.route("**/api/v1/drivers/max_verstappen", (route) => route.fulfill({ json: profile }));
  await page.route("**/api/v1/drivers/max_verstappen/results**", (route) => route.fulfill({ json: results }));
  await page.goto("/drivers/max_verstappen");
  await expect(crumb(page)).toHaveText("MAX VERSTAPPEN");
});

test("a race's results say who didn't start and who retired", async ({ page }) => {
  await page.goto("/races/193");
  const row = (name: string) => page.locator(".result-row").filter({ hasText: name });
  await expect(row("Bottas").locator("span").first()).toHaveText("DNS");
  await expect(row("Stroll").locator("span").first()).toHaveText("DNF");
});

test("a driver's results show a retirement and a non-start, not a finishing place", async ({ page }) => {
  const results = await saved("drivers-antonelli-results-2026.json");
  // his Italian and Spanish Grands Prix as a retirement (the API still gives a position) and a non-start
  const changes: Record<string, object> = {
    "Italian Grand Prix": { position: 21, position_text: "R", status: "Retired" },
    "Spanish Grand Prix": { position: 22, position_text: "W", status: "Did not start" },
  };
  for (const r of results.results) Object.assign(r, changes[r.race_name] ?? {});
  await page.route("**/api/v1/drivers/antonelli/results**", (route) => route.fulfill({ json: results }));
  await page.goto("/drivers/antonelli");
  const row = (name: string) => page.locator(".result-row").filter({ hasText: name });
  // the position cell and nothing after it (a lost-places number would follow the word)
  await expect(row("Italian Grand Prix").locator("div.text-right")).toHaveText("DNF");
  await expect(row("Spanish Grand Prix").locator("div.text-right")).toHaveText("DNS");
  await expect(row("Azerbaijan Grand Prix").locator("div.text-right")).toContainText("5");
});

test("September has three letters, as every month does", async ({ page }) => {
  await page.goto("/races");
  await expect(page.getByText("06 Sep 2026")).toBeVisible();
  await expect(page.getByText(/\bSept\b/)).toHaveCount(0);

  await page.goto("/drivers/antonelli");
  // the date shows under the race's name below 1024 px and in its own column from 1024 px
  await expect(page.locator(".result-row").filter({ hasText: "Italian Grand Prix" })).toContainText("06 Sep");
  await expect(page.getByText(/\bSept\b/)).toHaveCount(0);
});

test("a career that starts in PitWall's first season says its numbers start there", async ({ page }) => {
  await allSeasons(page);
  const profile = await saved("drivers-antonelli.json");
  const since2018 = {
    ...profile,
    career_seasons: [{ season: 2018, points: 408, wins: 11, races: 21 }, ...profile.career_seasons],
  };
  await page.route("**/api/v1/drivers/antonelli", (route) => route.fulfill({ json: since2018 }));
  await page.goto("/drivers/antonelli");
  await expect(page.getByText("Career numbers since 2018, the first season PitWall holds")).toBeVisible();
});

test("a career that starts later says nothing about where its numbers start", async ({ page }) => {
  await allSeasons(page);
  await page.goto("/drivers/antonelli");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ANTONELLI");
  // the seasons are in (the picker lists all 9), so the line has had its chance to show
  await expect(page.getByRole("combobox", { name: "Select season" }).locator("option")).toHaveCount(9);
  await expect(page.getByText(/^Career numbers since/)).toHaveCount(0);
});
