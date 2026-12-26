import { mkdirSync } from "node:fs";
import path from "node:path";
import { test, type Page, type TestInfo } from "@playwright/test";
import { blockOutside, OUT, runOf, shotsDir } from "./kit";

// The pages with nothing of their own to show (no such address, a page that broke, one on its way), and a race opened
// from the Races page, moment by moment.
test.beforeEach(async ({ context, baseURL }) => {
  await blockOutside(context, new URL(baseURL ?? "http://127.0.0.1").hostname);
});

function shots(page: Page, info: TestInfo, name: string) {
  const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
  mkdirSync(dir, { recursive: true });
  return (what: string) => page.screenshot({ path: path.join(dir, `quiet-${name}-${what}.png`) });
}

test("quiet, no such page", async ({ page }, info) => {
  await page.goto("/no-such-page");
  await page.waitForTimeout(2500);
  await shots(page, info, "missing")("settled");
});

test("quiet, a page that broke", async ({ page }, info) => {
  await page.goto("/races");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const sort = Array.prototype.sort;
    Array.prototype.sort = function (by) {
      if (this[0]?.surname) throw new Error("broken on purpose");
      return sort.call(this, by);
    };
  });
  const menu = page.getByRole("banner").getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("banner").getByRole("link", { name: /^drivers$/i }).filter({ visible: true }).click();
  await page.waitForTimeout(2500);
  await shots(page, info, "broke")("settled");
});

test("quiet, a race opened from the list", async ({ page }, info) => {
  const shot = shots(page, info, "open");
  await page.route("**/api/v1/races/186", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.goto("/races");
  await page.waitForTimeout(1500);
  const row = page.locator('ol a[href="/races/186"]');
  await row.scrollIntoViewIfNeeded();
  await shot("0-before");
  await row.click();
  for (const at of ["1", "2", "3", "4"]) {
    await shot(`${at}-gliding`);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(900);
  await shot("5-waiting");
  await page.waitForTimeout(3500);
  await shot("6-settled");
});
