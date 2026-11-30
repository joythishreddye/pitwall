import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Route } from "@playwright/test";

// The message a page shows when its data doesn't load is readable: small red text is f1-red-text (#FF5C5C, 6.33:1
// on the page's background), never the brand red #DC0000 (3.69:1), per DESIGN.md. Before, the shared error message
// on Standings, Races and Drivers used the brand red at 14 px. And a season picked with no connection shows that error,
// where Drivers showed "NO DRIVERS MATCH FILTER" and Standings an empty table under "Loading...", and loads once the
// connection is back; a season already loaded keeps its list offline. And a season list that failed to load is tried
// again when the picker is opened.

let errors: string[] = [];
// the browser logs a failed request as a console error; these tests fail the API's calls on purpose, and any other
// failed request (a missing asset, a blocked host) still counts
const FAILED_ON_PURPOSE = /\/api\/v1\//;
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

const PAGES = [
  { path: "/standings", message: "Failed to load standings data" },
  { path: "/races", message: "Failed to load race calendar" },
  { path: "/drivers", message: "Failed to load drivers" },
];

for (const { path, message } of PAGES) {
  test(`${path}'s load error is readable red text with a Retry`, async ({ page }) => {
    await page.route("**/api/v1/**", (route) => route.fulfill({ status: 503, json: { detail: "busy" } }));
    await page.goto(path);
    const text = page.getByText(message, { exact: true });
    await expect(text).toBeVisible();
    await expect(text).toHaveCSS("color", "rgb(255, 92, 92)");
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  });
}

// Picked offline, 2025 fails as a dropped connection does; back online, the page loads it by itself, with no Retry
// tap. 2025's calls are answered from the saved 2026 data, since only the load's path is under test; the test answers
// them itself, so the reload doesn't depend on when the browser's network comes back. The Races page isn't here: it
// changes season through its address, so offline that step is Next's navigation, not this load.
const OFFLINE_PAGES = [
  { path: "/standings", message: "Failed to load standings data", loaded: /^Round \d+ · 2025 season$/ },
  { path: "/drivers", message: "Failed to load drivers", loaded: /DRIVERS \/\/ 2025 CHAMPIONSHIP$/ },
];
const SAVED_2025: [RegExp, string][] = [
  [/\/api\/v1\/standings\/2025\/progression$/, "standings-2026-progression.json"],
  [/\/api\/v1\/standings\/2025$/, "standings-2026.json"],
  [/\/api\/v1\/seasons\/2025\/races$/, "seasons-2026-races.json"],
];

/** Answers a 2025 call with its saved 2026 data. */
async function answerFromSaved(route: Route) {
  const url = new URL(route.request().url());
  const file = SAVED_2025.find(([pattern]) => pattern.test(url.pathname))?.[1];
  if (!file) return route.fulfill({ status: 404 });
  const body = await readFile(path.join(test.info().project.testDir, "fixtures/api", file), "utf8");
  return route.fulfill({ contentType: "application/json", body });
}

for (const { path: pagePath, message, loaded } of OFFLINE_PAGES) {
  test(`${pagePath} offline: a season picked shows the error, and loads once the connection is back`, async ({
    context,
    page,
  }) => {
    await page.goto(pagePath);
    // the page's own loads and Next's link prefetches finish first, so only the season's load meets the dropped line
    await page.waitForLoadState("networkidle");
    let offline = false;
    let reloads = 0;
    await page.route(/\/api\/v1\/.*2025/, async (route) => {
      if (offline) return route.abort("internetdisconnected");
      reloads += 1;
      return answerFromSaved(route);
    });
    offline = true;
    await context.setOffline(true);
    await page.getByRole("combobox", { name: "Select season" }).selectOption("2025");
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();

    offline = false;
    await context.setOffline(false);
    await expect(page.getByText(loaded)).toBeVisible();
    await expect(page.getByText(message, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    expect(reloads).toBeGreaterThan(0);
  });
}

// Offline, a season already on screen once stays when it's picked again, though it's older than the client's one
// minute (so it refreshes) and the refresh fails: only a load with nothing to show is an error. Before the list pages
// checked the error first, the refresh's failure replaced the list. The clock is fixed, then moved 2 minutes on.
const SEEN_PAGES = [
  {
    path: "/standings",
    message: "Failed to load standings data",
    shown: (year: number) => new RegExp(`^Round \\d+ · ${year} season$`),
  },
  {
    path: "/drivers",
    message: "Failed to load drivers",
    shown: (year: number) => new RegExp(`DRIVERS // ${year} CHAMPIONSHIP$`),
  },
];

for (const { path: pagePath, message, shown } of SEEN_PAGES) {
  test(`${pagePath} offline: a season already loaded stays when picked again, though its refresh fails`, async ({
    context,
    page,
  }) => {
    const start = new Date("2026-11-25T18:00:00Z");
    await page.clock.setFixedTime(start);
    await page.goto(pagePath);
    await expect(page.getByText(shown(2026))).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.route(/\/api\/v1\/.*2025/, answerFromSaved);
    const picker = page.getByRole("combobox", { name: "Select season" });
    await picker.selectOption("2025");
    await expect(page.getByText(shown(2025))).toBeVisible();

    let refreshes = 0;
    await page.route(/\/api\/v1\/.*2026/, (route) => {
      refreshes += 1;
      return route.abort("internetdisconnected");
    });
    await context.setOffline(true);
    await page.clock.setFixedTime(new Date(start.getTime() + 2 * 60_000));
    await picker.selectOption("2026");
    await expect.poll(() => refreshes).toBeGreaterThan(0);
    // the failed refresh has settled (its error, if shown, renders within a frame or two)
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
    await expect(page.getByText(shown(2026))).toBeVisible();
    await expect(page.getByText(message, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  });
}

// The season picker's list failed: it offers only the season shown. Opening it tries the list again, so the other
// seasons appear without a reload. The picker acts only once the failure has reached the page (before that it offers
// the same one season while loading), so focusing is retried until the list arrives; focus during the load calls
// nothing, so the count still shows one retry.
const SEASONS_FAILED = (r: { url(): string; status(): number }) =>
  r.url().endsWith("/api/v1/seasons") && r.status() === 503;
const ALL_SEASONS = ["2026 (23 races)", "2025 (24 races)"];

test("a season list that failed to load is tried again when the picker is opened", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/v1/seasons", async (route) => {
    calls += 1;
    if (calls === 1) return route.fulfill({ status: 503, json: { detail: "busy" } });
    return route.continue();
  });
  const failed = page.waitForResponse(SEASONS_FAILED);
  await page.goto("/standings");
  await failed;
  const picker = page.getByRole("combobox", { name: "Select season" });
  await expect(page.getByText(/^Round \d+ · 2026 season$/)).toBeVisible();
  await expect(picker.locator("option")).toHaveText(["2026"]);
  expect(calls).toBe(1);

  await expect(async () => {
    await picker.blur();
    await picker.focus();
    await expect(picker.locator("option")).toHaveText(ALL_SEASONS, { timeout: 1_000 });
  }).toPass();
  expect(calls).toBe(2);
});

// Closing the picker keeps its focus, so when the retry fails too, the next tap or click on it (no new focus) tries
// again. Each step waits up to 2 s for its call before trying again, so a step that did call is never repeated.
test("a picker that is already focused tries a failed list again when tapped", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/v1/seasons", async (route) => {
    calls += 1;
    if (calls <= 2) return route.fulfill({ status: 503, json: { detail: "busy" } });
    return route.continue();
  });
  const failed = page.waitForResponse(SEASONS_FAILED);
  await page.goto("/standings");
  await failed;
  const picker = page.getByRole("combobox", { name: "Select season" });
  await expect(page.getByText(/^Round \d+ · 2026 season$/)).toBeVisible();

  await expect(async () => {
    await picker.blur();
    await picker.focus();
    await expect.poll(() => calls, { timeout: 2_000 }).toBe(2);
  }).toPass();
  await expect(picker).toBeFocused();
  // the second failure has reached the page once a press calls again; the list then arrives with focus never moving
  await expect(async () => {
    await picker.dispatchEvent("pointerdown");
    await expect.poll(() => calls, { timeout: 2_000 }).toBe(3);
  }).toPass();
  await expect(picker).toBeFocused();
  await expect(picker.locator("option")).toHaveText(ALL_SEASONS);
});
