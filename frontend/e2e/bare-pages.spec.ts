import { expect, test, type Page } from "@playwright/test";

// The pages with nothing of their own to show, on the race page's flag: an address with no page, a page whose code broke,
// and a race whose page is still on its way. Each says so in its words, under the light top bar, and the first two offer
// four pages to go to.

let errors: string[] = [];
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    // The browser logs a page that isn't there as a failed load, which is what these tests ask for
    if (msg.text().startsWith("Failed to load resource") && NOWHERE.some((url) => msg.location().url.endsWith(url))) return;
    errors.push(msg.text());
  });
  // What React couldn't match or recover from comes this way, not to the console
  page.on("pageerror", (err) => errors.push(err.message));
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

const NOWHERE = ["/no-such-page", "/races/2026/monza", "/standings/2024"];
const headline = (page: Page) => page.getByRole("heading", { level: 1 });
const others = (page: Page) => page.getByRole("navigation", { name: "Other pages" }).getByRole("link");

/** Nothing runs past the screen's side, and each way on is tall enough for a thumb and on the first screen. */
async function fits(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  const tall = Math.max(page.viewportSize()!.height, 760);
  for (const link of await others(page).all()) {
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y + box.height).toBeLessThanOrEqual(tall);
  }
}

for (const url of NOWHERE) {
  test(`${url}, which has no page, says so and offers four that exist`, async ({ page }) => {
    const answer = await page.goto(url);
    expect(answer?.status()).toBe(404);
    await expect(headline(page)).toHaveText("There's no page here.");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#E6E8E8");
    // The light bar has no ground of its own; the dark one does
    await expect(page.getByRole("banner")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(others(page)).toHaveText(["Homepage", "Races", "Standings", "Drivers"]);
    await fits(page);
    await others(page).filter({ hasText: "Races" }).click();
    await expect(page).toHaveURL(/\/races$/);
    await expect(headline(page)).not.toHaveText("There's no page here.");
    expect(errors).toEqual([]);
  });
}

/** On the Races page, breaks the drivers page, by breaking the sorting of drivers, until mended. */
async function racesWithDriversBroken(page: Page, open = true) {
  if (open) await page.goto("/races");
  await expect(headline(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const sort = Array.prototype.sort;
    Object.assign(window, { mend: () => Object.assign(Array.prototype, { sort }) });
    Array.prototype.sort = function (by) {
      if (this[0]?.surname) throw new Error("broken on purpose");
      return sort.call(this, by);
    };
  });
}

/** From the top bar, or a phone's menu: the page changes with no reload, so what was broken stays broken. */
async function openDrivers(page: Page) {
  const bar = page.getByRole("banner");
  const menu = bar.getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) await menu.click();
  await bar.getByRole("link", { name: /^drivers$/i }).filter({ visible: true }).click();
}

test("a page that breaks says so, and Try again brings it back", async ({ page }) => {
  await racesWithDriversBroken(page);
  await openDrivers(page);
  await expect(headline(page)).toHaveText("This page broke down.");
  await expect(page).toHaveURL(/\/drivers$/);
  // Never the page that broke: a link to it would do nothing
  await expect(others(page)).toHaveText(["Homepage", "Races", "Standings", "Academy"]);
  await fits(page);
  await page.evaluate(() => (window as unknown as { mend: () => void }).mend());
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(headline(page)).toHaveText("Drivers");
  // React logs what the page threw; nothing else went wrong
  expect(errors.filter((text) => !text.includes("broken on purpose"))).toEqual([]);
});

// A page often breaks because something it needs didn't come, and then the flag doesn't come either
test("a page that breaks with the connection gone still says so", async ({ page }) => {
  await racesWithDriversBroken(page);
  await page.route("**/_next/static/**", (route) => route.abort("internetdisconnected"));
  await openDrivers(page);
  await expect(headline(page)).toHaveText("This page broke down.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await fits(page);
  // Back with the connection: the next page that breaks has its flag
  await expect(page.locator("#flag")).toHaveCount(0);
  await page.unroute("**/_next/static/**");
  await page.evaluate(() => (window as unknown as { mend: () => void }).mend());
  await others(page).filter({ hasText: "Races" }).click();
  await expect(headline(page)).not.toHaveText("This page broke down.");
  await racesWithDriversBroken(page, false);
  await openDrivers(page);
  await expect(headline(page)).toHaveText("This page broke down.");
  await expect(page.locator("#flag")).toBeVisible();
  const elsewhere = errors.filter((text) => !/broken on purpose|ERR_INTERNET_DISCONNECTED|chunk/i.test(text));
  expect(elsewhere).toEqual([]);
});

// The race's own answer never comes, so what shows is what stands there until it does
test("a race on its way shows the flag's page, not another look", async ({ page }) => {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/v1/races/186", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/races");
  await page.locator('a[href="/races/186"]').first().click();
  await expect(page.getByRole("status").filter({ hasText: "Loading the race…" })).toBeVisible();
  await expect(page.getByRole("region", { name: "The race" })).toBeVisible();
  letGo();
  await expect(headline(page)).toContainText("Antonelli wins from 19th.");
  expect(errors).toEqual([]);
});
