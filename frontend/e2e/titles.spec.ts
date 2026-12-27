import { expect, test } from "@playwright/test";

// Each section names its browser tab, and a page inside a section inherits that title. The served HTML
// carries the title, so the test reads that HTML with no browser: no script runs and nothing calls the API.
const TITLES: [string, string][] = [
  ["/", "PitWall — AI Race Engineer"],
  ["/standings", "Standings · PitWall"],
  ["/compare", "Compare · PitWall"],
  ["/races", "Races · PitWall"],
  ["/races/193", "Brazilian Grand Prix 2026 · PitWall"],
  // An id no race can have, and one the API doesn't know, keep the section's
  ["/races/0", "Races · PitWall"],
  ["/races/999999", "Races · PitWall"],
  ["/drivers", "Drivers · PitWall"],
  ["/chat", "Chat · PitWall"],
  ["/predictions", "Predictions · PitWall"],
  ["/live", "Live · PitWall"],
  ["/academy", "Academy · PitWall"],
  ["/dashboard", "Live Dashboard · PitWall"],
];

test("each section names its browser tab", async ({ request }) => {
  for (const [path, title] of TITLES) {
    // As a link preview asks: a browser gets a race's title a moment after the page, once the API has named it
    const response = await request.get(path, { headers: { "User-Agent": "Slackbot-LinkExpanding 1.0" } });
    expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);
    const html = await response.text();
    expect(html.match(/<title>([^<]*)<\/title>/)?.[1], path).toBe(title);
  }
});
