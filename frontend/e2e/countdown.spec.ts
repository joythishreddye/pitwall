import path from "node:path";
import { expect, test } from "@playwright/test";

// The briefing's countdown and the races pages agree on when a race starts: Qatar 2026 at 2026-11-29T16:00Z. The
// briefing sends that instant with its zone; the races pages read Jolpica's UTC start time, which the API sends
// without a zone ("16:00:00", e2e/fixtures/api/seasons-2026-races.json).

// Nothing reaches the network beyond this machine (as in shell.spec.ts).
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

for (const timezoneId of ["America/Los_Angeles", "Asia/Tokyo"]) {
  test.describe(`the next race countdown in ${timezoneId}`, () => {
    test.use({ timezoneId });

    // The homepage's countdown is the briefing's now (home.spec.ts): it counts to the instant the briefing
    // sends, so the zone can't move it. RACE DAY isn't on the briefing page, so its two tests went with the
    // old Next Race tile. The saved example holds until Practice 1 (Nov 27), so on Nov 28 the page also says it's
    // updating; its countdown runs on the page's own clock and stays (home.spec.ts).
    test("the homepage counts to the race's start, not to midnight of its day", async ({ page }) => {
      const file = path.join(test.info().project.testDir, "fixtures/api/briefing/race-week-qatar.json");
      await page.route("**/api/v1/briefing**", (route) => route.fulfill({ path: file }));
      await page.clock.setFixedTime(new Date("2026-11-28T16:00:00Z"));
      await page.goto("/");
      // The hero's four boxes: days, hours, minutes, seconds
      const timer = page.getByRole("timer", { name: "Time to the race" });
      await expect(timer.locator("[data-value]")).toHaveText(["01", "00", "00", "00"]);
    });

    test("the races page agrees: on race day before the start, that race is upcoming", async ({ page }) => {
      // Every call the page makes has a saved answer, so the browser logs no errors
      const errors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      await page.clock.setFixedTime(new Date("2026-11-28T16:00:00Z"));
      await page.goto("/races");
      const qatar = page.locator('a[href="/races/195"]');
      await expect(qatar).toContainText("UPCOMING");
      await expect(qatar).not.toContainText("COMPLETED");
      await expect(page.locator('a[href="/races/1388"]')).not.toContainText("UPCOMING");
      await expect(page.getByRole("combobox", { name: "Select season" })).toContainText("2026 (23 races)");
      expect(errors).toEqual([]);
    });

    test("the race's own page agrees: before the start, the race hasn't taken place yet", async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      // Sun 29 Nov 12:00 UTC: past midnight UTC of Qatar's date, where the page used to stop calling it upcoming,
      // and 4 hours before the start
      await page.clock.setFixedTime(new Date("2026-11-29T12:00:00Z"));
      await page.goto("/races/195");
      await expect(page.getByText("This race hasn't taken place yet.", { exact: false })).toBeVisible();
      await expect(page.getByText("Results for this race are not yet available.")).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test("after the start and before results, the race's own page says results aren't in yet", async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      // Sun 29 Nov 17:00 UTC: an hour after lights out, with no results stored yet
      await page.clock.setFixedTime(new Date("2026-11-29T17:00:00Z"));
      await page.goto("/races/195");
      await expect(page.getByText("Results for this race are not yet available.")).toBeVisible();
      await expect(page.getByText("This race hasn't taken place yet.", { exact: false })).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  });
}
