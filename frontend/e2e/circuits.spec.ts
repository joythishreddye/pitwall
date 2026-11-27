import path from "node:path";
import { expect, test } from "@playwright/test";

// Circuit drawings and facts are matched on the API's circuit name (lib/constants/circuits.ts). Qatar's circuit
// comes back as "Lusail International Circuit", while its entry is keyed `losail` (Jolpica's circuit id).

// Nothing reaches the network beyond this machine (as in shell.spec.ts).
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

test("the race week picture draws Qatar's circuit", async ({ page }) => {
  // Wed 25 Nov: Qatar (round 22, Sun 29 Nov) is the next race. The briefing picks the view, so the page
  // gets the saved Qatar race-week example
  const file = path.join(test.info().project.testDir, "fixtures/api/briefing/race-week-qatar.json");
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ path: file }));
  await page.clock.setFixedTime(new Date("2026-11-25T19:00:00Z"));
  await page.goto("/");
  const picture = page.locator('section[aria-labelledby="picture-heading"]');
  await expect(picture).toContainText("Lusail International Circuit");
  // The outline and its start marker sit in their own aria-hidden frame
  await expect(picture.locator('div[aria-hidden="true"] svg').first()).toBeVisible();
  await expect(picture.getByText("Start / finish", { exact: true })).toBeVisible();
});
