import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Small things the live-site check found on the race and driver pages (2026-11-28):
// - a race page's breadcrumb ended in its id ("194"); it names the race now, and a driver's ref reads as words;
// - every driver with no finishing place read DNF: one who didn't start reads DNS now (DSQ, NC and DNQ likewise);
// - on a driver's page a retirement read as a finishing place (P21, with a lost-places number), since the API gives
//   retirements a position too; it reads DNF now;
// - September read "Sept" (the browser's en-GB month), the only four-letter month;
// - a driver's career numbers start in 2018, PitWall's first season, with nothing to say so (Hamilton's 44 wins); every
//   driver's page says so now, since a career that began earlier can't be told apart (Kubica's came back in 2019).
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

test("on a narrow phone a long race name ends in an ellipsis, and the crumbs before it keep their width", async ({
  page,
}) => {
  const race = await saved("races-193.json");
  await page.route("**/api/v1/races/193", (route) =>
    route.fulfill({ json: { ...race, name: "70th Anniversary Grand Prix" } }),
  );
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/races/193");
  await expect(crumb(page)).toHaveText("70TH ANNIVERSARY GRAND PRIX");
  const items = page.getByRole("navigation", { name: "Breadcrumb" }).locator("li");
  await expect(items).toHaveCount(3);
  // HOME and RACES aren't squeezed under their text (it would run into the chevrons)
  for (const i of [0, 1]) {
    const over = await items.nth(i).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(over, `crumb ${i + 1} is squeezed under its text`).toBeLessThanOrEqual(0);
  }
  // the race's name is the one cut short, inside the screen
  const last = (await crumb(page).boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(320);
  expect(await crumb(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test("a driver's breadcrumb reads his ref as words", async ({ page }) => {
  const profile = await saved("drivers-antonelli.json");
  const results = await saved("drivers-antonelli-results-2026.json");
  await page.route("**/api/v1/drivers/max_verstappen", (route) => route.fulfill({ json: profile }));
  await page.route("**/api/v1/drivers/max_verstappen/results**", (route) => route.fulfill({ json: results }));
  await page.goto("/drivers/max_verstappen");
  await expect(crumb(page)).toHaveText("MAX VERSTAPPEN");
});

test("a path segment named like an object's own property still reads as a word", async ({ page }) => {
  // the label lookup found Object's constructor for "constructor" and the page threw
  const profile = await saved("drivers-antonelli.json");
  const results = await saved("drivers-antonelli-results-2026.json");
  await page.route("**/api/v1/drivers/constructor", (route) => route.fulfill({ json: profile }));
  await page.route("**/api/v1/drivers/constructor/results**", (route) => route.fulfill({ json: results }));
  await page.goto("/drivers/constructor");
  await expect(crumb(page)).toHaveText("CONSTRUCTOR");
});

// f1-red-text, #FF5C5C
const RED_TEXT = "rgb(255, 92, 92)";
const BRAND_RED = "rgb(220, 0, 0)";

test("a race's results say who didn't start and who retired", async ({ page }) => {
  await page.goto("/races/193");
  const row = (name: string) => page.locator(".result-row").filter({ hasText: name });
  await expect(row("Bottas").locator("span").first()).toHaveText("DNS");
  await expect(row("Stroll").locator("span").first()).toHaveText("DNF");
  // small red text in the brighter red (DESIGN.md: f1-red is for fills, bars, icons and borders)
  await expect(row("Bottas").locator("span").first()).toHaveCSS("color", RED_TEXT);
  await expect(row("Stroll").locator("span").first()).toHaveCSS("color", RED_TEXT);
  // the warning icon beside the label (from 1024 px) keeps the brand red: DESIGN.md gives icons f1-red
  await expect(row("Stroll").locator("span").first().locator("svg")).toHaveCSS("color", BRAND_RED);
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
  await expect(row("Italian Grand Prix").locator("div.text-right span").first()).toHaveCSS("color", RED_TEXT);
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

test("a driver's page says where its career numbers start", async ({ page }) => {
  await allSeasons(page);
  await page.goto("/drivers/antonelli");
  await expect(page.getByText("Career numbers since 2018, the first season PitWall holds")).toBeVisible();
});

test("once PitWall holds every season since 1950, the line goes", async ({ page }) => {
  const seasons = Array.from({ length: 77 }, (_, i) => ({ year: 2026 - i, race_count: 22 }));
  await page.route("**/api/v1/seasons", (route) => route.fulfill({ json: seasons }));
  await page.goto("/drivers/antonelli");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ANTONELLI");
  // the seasons are in (the picker lists all 77), so the line has had its chance to show
  await expect(page.getByRole("combobox", { name: "Select season" }).locator("option")).toHaveCount(77);
  await expect(page.getByText(/^Career numbers since/)).toHaveCount(0);
});
