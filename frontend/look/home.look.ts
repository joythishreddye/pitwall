import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { shoot, watch } from "./kit";

// The homepage in its three states, served as e2e/home.spec.ts serves them: one saved briefing example from
// e2e/fixtures/api/briefing/, its standings when saved, and the clock started at the example's moment (time runs, so the motion plays). A change to the
// homepage adds what it changes here (a hover, a click, an answer), so Claude sees it before Joythish does.
const STATES = [
  { name: "off-season", example: "off-season-2026", at: "2026-12-09T13:00:00Z" },
  { name: "race-week", example: "race-week-abu-dhabi", at: "2026-12-02T16:00:00Z" },
  { name: "after-race", example: "after-race-abu-dhabi", at: "2026-12-06T18:00:00Z" },
];

// Nothing reaches the network beyond this machine (as in the e2e suite)
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

for (const { name, example, at } of STATES) {
  test(`home, ${name}`, async ({ page }, info) => {
    const api = path.join(info.project.testDir, "..", "e2e", "fixtures", "api");
    const standings = path.join(api, "briefing", "standings", `${example}.json`);
    if (existsSync(standings)) {
      await page.route("**/api/v1/standings/*", (route) => route.fulfill({ path: standings }));
    }
    await page.route("**/api/v1/briefing**", (route) =>
      route.fulfill({ path: path.join(api, "briefing", `${example}.json`) }),
    );
    // install, not setFixedTime: GSAP times its motion with Date.now, which a fixed clock stops.
    await page.clock.install({ time: new Date(at) });
    const problems = watch(page);
    const start = Date.now();
    await page.goto("/", { waitUntil: "commit" });
    await shoot(page, info, `home-${name}`, start, problems);
  });
}
