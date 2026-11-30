import { expect, test } from "@playwright/test";

// A race shows the day it ran at its circuit. The API stores the UTC date, so Las Vegas 2026 (race 194), which
// started Saturday 21 Nov at 20:00 local (04:00 UTC on the 22nd), read Sunday 22 Nov on the races list, its race page
// and the homepage. The API's local_date gives the circuit's day (e2e/fixtures/api: every race's local_date is its
// date except Las Vegas's). Countdowns still count to the UTC start (countdown.spec.ts).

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
  // Wednesday after Las Vegas, before Qatar: Las Vegas is a recent result on the homepage
  await page.clock.setFixedTime(new Date("2026-11-25T18:00:00Z"));
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

test("the races list shows Las Vegas on the Saturday it ran", async ({ page }) => {
  await page.goto("/races");
  const card = page.locator('a[href="/races/194"]');
  await expect(card).toContainText("21 Nov 2026");
  await expect(card).not.toContainText("22 Nov");
  // a race that doesn't cross midnight UTC keeps its day
  await expect(page.locator('a[href="/races/195"]')).toContainText("29 Nov 2026");
});

test("the race page's header shows the day at the circuit", async ({ page }) => {
  await page.goto("/races/194");
  const line = page.getByRole("heading", { level: 1 }).locator("xpath=following-sibling::div[1]");
  await expect(line).toContainText("2026-11-21");
  await expect(line).not.toContainText("2026-11-22");
});

test("the homepage's recent results show the day at the circuit", async ({ page }) => {
  await page.goto("/");
  const card = page.locator('a[href="/races/194"]');
  await expect(card).toContainText("2026-11-21");
  await expect(card).not.toContainText("2026-11-22");
});
