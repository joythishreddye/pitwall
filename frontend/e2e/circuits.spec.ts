import path from "node:path";
import { expect, test } from "@playwright/test";
import { circuitPaths } from "../lib/constants/circuits";

// Circuit drawings are matched on the API's circuit name (lib/constants/circuits.ts). Qatar's circuit
// comes back as "Lusail International Circuit", while its entry is keyed `losail` (Jolpica's circuit id).

// Nothing reaches the network beyond this machine (as in shell.spec.ts).
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

test("the race week map draws Qatar's circuit", async ({ page }) => {
  // Wed 25 Nov: Qatar (round 22, Sun 29 Nov) is the next race. The briefing picks the view, so the page
  // gets the saved Qatar race-week example
  const file = path.join(test.info().project.testDir, "fixtures/api/briefing/race-week-qatar.json");
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ path: file }));
  await page.clock.setFixedTime(new Date("2026-11-25T19:00:00Z"));
  await page.goto("/");
  // The homepage map parks its lens on the next race: Lusail's outline (keyed `losail`) is on the map and the lens
  // names the race
  await expect(page.locator("[data-map-field]")).toContainText("Qatar Grand Prix");
  await expect(page.locator('[data-day-tracks] path[data-round="22"]')).toHaveAttribute("d", circuitPaths.losail.d);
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

test("a race's own page draws its circuit", async ({ page }) => {
  await page.goto("/races/195");
  await expect(page.locator(`path[d="${circuitPaths.losail.d}"]`).first()).toBeAttached();
});
