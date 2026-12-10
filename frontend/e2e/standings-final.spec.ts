import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The standings subtitle says "Final standings" only once the table is the season's last: its round is the
// calendar's last, every race has a winner, and the table holds that round's Grand Prix, not only its sprint
// (post-finale audit, Dec 8, 2026: after the finale it still read "Round 23 · 2026 season"). The saved data
// is 2026 after round 21, so each test answers the two calls with that data moved on to the finale.

type Standings = { round: number; driver_standings: { wins: number }[] };
type Race = { round: number; winner: unknown };

async function saved<T>(file: string): Promise<T> {
  const text = await readFile(path.join(test.info().project.testDir, "fixtures/api", file), "utf8");
  return JSON.parse(text) as T;
}

/** Opens /standings with the saved 2026 data at round ``round``, the leader given ``extraWins`` more wins. */
async function openAt(page: Page, round: number, extraWins: number) {
  const standings = await saved<Standings>("standings-2026.json");
  const races = await saved<Race[]>("seasons-2026-races.json");
  const winner = races.find((r) => r.winner != null)?.winner;
  standings.round = round;
  standings.driver_standings[0].wins += extraWins;
  for (const race of races) race.winner ??= winner;
  await page.route(/\/api\/v1\/standings\/2026$/, (route) => route.fulfill({ json: standings }));
  await page.route(/\/api\/v1\/seasons\/2026\/races$/, (route) => route.fulfill({ json: races }));
  await page.goto("/standings");
}

test("after the finale's Grand Prix the standings say they're final", async ({ page }) => {
  await openAt(page, 23, 2);
  await expect(page.getByText("Final standings · 2026 season", { exact: true })).toBeVisible();
});

test("a table stored after the finale's sprint alone still names its round", async ({ page }) => {
  // Round 23's table with only 22 Grand Prix wins in it: the sprint is in, the race isn't
  await openAt(page, 23, 1);
  await expect(page.getByText("Round 23 · 2026 season", { exact: true })).toBeVisible();
});
