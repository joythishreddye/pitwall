import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

// The message a page shows when its data doesn't load is readable: small red text is f1-red-text (#FF5C5C, 6.33:1
// on the page's background), never the brand red #DC0000 (3.69:1), per DESIGN.md. Before, the shared error message
// on Standings, Races and Drivers used the brand red at 14 px. And a season picked with no connection shows that error,
// where Drivers showed "NO DRIVERS MATCH FILTER" and Standings an empty table under "Loading...", and loads once the
// connection is back.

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
      const url = new URL(route.request().url());
      const file = SAVED_2025.find(([pattern]) => pattern.test(url.pathname))?.[1];
      if (!file) return route.fulfill({ status: 404 });
      reloads += 1;
      const body = await readFile(path.join(test.info().project.testDir, "fixtures/api", file), "utf8");
      return route.fulfill({ contentType: "application/json", body });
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
