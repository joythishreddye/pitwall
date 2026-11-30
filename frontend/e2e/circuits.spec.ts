import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { circuitPaths } from "../lib/constants/circuits";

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

test("every 2026 race card draws its circuit, Sepang's (round 16) included", async ({ page }) => {
  await page.goto("/races");
  await expect(page.getByRole("combobox", { name: "Select season" })).toContainText("2026 (23 races)");
  const cards = page.locator('a.race-card[href^="/races/"]');
  await expect(cards).toHaveCount(23);
  const sepang = cards.filter({ hasText: "R16" });
  await expect(sepang).toContainText("Sepang");
  // Sepang's own drawing, not just any path (cards past the sixth draw on scroll, so their stroke can be empty)
  await expect(sepang.locator("svg path").first()).toHaveAttribute("d", circuitPaths.sepang.d);
  for (const card of await cards.all()) {
    await expect(card.locator("svg path").first()).toBeAttached();
  }
});

test.describe("a race's circuit facts", () => {
  test("a 2026 race shows no DRS zones: the 2026 cars have no DRS", async ({ page }) => {
    await page.goto("/races/195");
    await expect(page.getByText("Turns", { exact: true })).toBeVisible();
    await expect(page.getByText("DRS Zones", { exact: true })).toHaveCount(0);
  });

  test("a race from the DRS years (2011 to 2025) shows its DRS zones", async ({ page }) => {
    // The saved Qatar race, served as if it were 2024's. Filled from the file, never fetched: a page route
    // wins over the context's host guard above, so a fetch here could leave the machine
    const file = path.join(test.info().project.testDir, "fixtures/api/races-195.json");
    const saved = JSON.parse(await readFile(file, "utf8"));
    await page.route("**/api/v1/races/195", (route) => route.fulfill({ json: { ...saved, season: 2024 } }));
    await page.goto("/races/195");
    await expect(page.getByText("DRS Zones", { exact: true })).toBeVisible();
  });
});
