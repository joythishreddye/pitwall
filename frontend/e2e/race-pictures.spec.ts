import { expect, test, type Page } from "@playwright/test";

// The race page's two looks, held to saved pictures at every width: one car's race with the full result under it (Monza
// 2026, race 186), and the gap between two cars on a split flag (Singapore 2026, race 190). "Reduce motion" is on, so
// every line is drawn at once.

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

/** A race's page once its laps are drawn and its fonts are in. */
async function drawn(page: Page, id: number, headline: string, lastLap: string) {
  await page.goto(`/races/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(headline);
  await expect(page.locator("#flag")).toHaveAttribute("aria-valuenow", lastLap);
  await expect(page.getByRole("table", { name: "Full result" }).locator("[role=row][data-code]")).toHaveCount(22);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForLoadState("networkidle");
}

test("one car's race and the full result look as approved", async ({ page }) => {
  await drawn(page, 186, "Antonelli wins from 19th.", "53");
  await expect(page).toHaveScreenshot("race-one-car.png", { fullPage: true });
});

test("the gap between two cars looks as approved", async ({ page }) => {
  await drawn(page, 190, "Verstappen leads every lap.", "62");
  await expect(page).toHaveScreenshot("race-gap.png");
});
