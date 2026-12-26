import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The Races page held to saved pictures at every width: a whole season at rest with its list under it, and a race under
// the hand (Monza 2026, won from 19th). "Reduce motion" is on, so the line is there at once.

const AFTER = new Date("2026-12-12T18:00:00Z");
const MONZA = 12; // its place on the line

let errors: string[] = [];
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

/** 2026 with all its races run, once its line is drawn, its list is in and its fonts are too. */
async function drawn(page: Page) {
  await page.clock.setFixedTime(AFTER);
  await page.route("**/api/v1/seasons/2026/races", (route) =>
    route.fulfill({ path: path.join(test.info().project.testDir, "fixtures/api/seasons-2026-races-final.json") }),
  );
  await page.goto("/races");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("23 races. 87 lead changes.");
  await expect(page.locator("#list li a")).toHaveCount(23);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForLoadState("networkidle");
}

test("a season at rest and its list look as approved", async ({ page }) => {
  await drawn(page);
  await expect(page).toHaveScreenshot("races-season.png", { fullPage: true });
});

test("a race under the hand looks as approved", async ({ page }) => {
  await drawn(page);
  const monza = page.locator(`[data-race="${MONZA}"]`);
  const box = await monza.boundingBox();
  if (!box) throw new Error("Monza has no place on the line");
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.45);
  await expect(monza).toHaveAttribute("data-hot");
  await expect(page.getByRole("heading", { level: 2, name: "Antonelli won from 19th." })).toBeVisible();
  await expect(page).toHaveScreenshot("races-hand.png");
});
