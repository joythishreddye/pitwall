import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

// The homepage in the new look (DESIGN.md, option A, the race broadcast). The briefing endpoint picks the view, so
// each test serves one saved example from e2e/fixtures/api/briefing/ (backend/scripts/write_briefing_fixtures.py),
// with the standings that example's lines speak for (briefing/standings/), and fixes the clock to its moment. The
// after-race example is Qatar's real result (races-195-run.json, saved from production on Dec 2). The fixture API
// alone answers with the off-season example.
//
// floor-ok: the old page's tests of its picture column, its 96px faces and its typed-in calls went with that layout
// (Dec 2: the typing was dropped, his answer); each view now has a full-page screenshot and the behaviour tests stay.

// Nothing reaches the network beyond this machine (as in shell.spec.ts)
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

test.use({ timezoneId: "America/Los_Angeles" });

const API = () => path.join(test.info().project.testDir, "fixtures/api");

/** Serve an example's standings and Qatar's run race for this page (the fixture API has Qatar as not yet run). */
async function routeData(page: Page, example: string) {
  await page.route("**/api/v1/standings/*", (route) =>
    route.fulfill({ path: path.join(API(), "briefing/standings", `${example}.json`) }),
  );
  await page.route("**/api/v1/races/195", (route) => route.fulfill({ path: path.join(API(), "races-195-run.json") }));
}

/** Serve one saved briefing example for this page, with its data, and fix the clock to its moment. */
async function openBriefing(page: Page, example: string, at: string) {
  await routeData(page, example);
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", `${example}.json`) }),
  );
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/");
}

/** A saved example as JSON, to serve changed. */
async function savedBriefing<T>(example: string): Promise<T> {
  return JSON.parse(await readFile(path.join(API(), "briefing", `${example}.json`), "utf8")) as T;
}

/** Serve a saved example changed into a case none of them covers, and fix the clock to its moment. */
async function openChangedBriefing<T>(page: Page, example: string, at: string, change: (briefing: T) => T) {
  const briefing = change(await savedBriefing<T>(example));
  await routeData(page, example);
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ json: briefing }));
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/");
}

const hero = (page: Page) => page.locator('section[aria-labelledby="hero-heading"]');
const radio = (page: Page) => page.locator('section[aria-labelledby="radio-heading"]');
const drivers = (page: Page) => page.locator('section[aria-labelledby="drivers-heading"]');
const weekend = (page: Page) => page.locator("#weekend");
const titleFight = (page: Page) => page.locator('section[aria-labelledby="title-fight-heading"]');

/** The hero's stats as [label, number] pairs (each label is a dt before its number's dd). */
function stats(scope: Locator) {
  return scope.locator("dl > div").evaluateAll((pairs) =>
    pairs.map((pair) => [pair.querySelector("dt")?.textContent ?? "", pair.querySelector("dd")?.textContent ?? ""]),
  );
}

/** The countdown's four boxes: days, hours, minutes, seconds. */
function countdown(scope: Locator) {
  return scope.getByRole("timer", { name: "Time to the race" }).locator("[data-value]").allTextContents();
}

// ── The three views ──────────────────────────────────────────────────────────

test("after a race: the winner's hero with the podium, the engineer's three lines, both tables and the next race", async ({
  page,
}) => {
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ANTONELLI WINS IN LUSAIL");
  await expect(hero(page)).toContainText("RACE RESULT");
  await expect(hero(page)).toContainText("QATAR GRAND PRIX · ROUND 22 OF 23 · SUN 29 NOV");
  // From the race's result and the standings after it
  await expect(hero(page)).toContainText(
    "From second on the grid to Antonelli's 10th win of 2026, 31.476 seconds ahead of Russell.",
  );
  const podium = hero(page).getByRole("list", { name: "Podium" }).getByRole("listitem");
  await expect(podium).toHaveCount(3);
  await expect(podium.nth(0)).toContainText("1:23:58.209");
  await expect(podium.nth(1)).toContainText("+31.476s");
  await expect(podium.nth(2)).toContainText("+33.017s");
  await expect(podium.nth(1)).toContainText("Mercedes · from P1");
  await expect(hero(page).getByRole("link", { name: "FULL RESULT" })).toHaveAttribute("href", "/races/195");
  await expect(hero(page).getByRole("link", { name: "ASK ABOUT THIS RACE" })).toHaveAttribute("href", "#ask");

  // The engineer says what no panel shows: the title, the biggest climber and who retired
  const lines = radio(page).getByRole("list", { name: "The briefing" }).getByRole("button");
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText("Antonelli is champion: 111 points clear.");
  await expect(lines.nth(1)).toContainText("Pérez gained the most places: 22nd on the grid to 18th.");
  await expect(lines.nth(2)).toContainText("Lindblad retired after 12 laps, Stroll after 25, Alonso after 34.");

  await expect(drivers(page)).toContainText("AFTER ROUND 22 OF 23");
  await expect(drivers(page).getByRole("listitem").first()).toContainText("CHAMPION");
  await expect(drivers(page).getByRole("listitem").nth(1)).toContainText("−111");
  // Both championships, as in race week: the same standings answer holds them
  const teams = page.locator('section[aria-labelledby="constructors-heading"]');
  await expect(teams).toContainText("AFTER ROUND 22 OF 23");
  await expect(teams.getByRole("listitem").first()).toContainText("MERCEDES");
  // The teams' title is decided (178 clear, 43 left): the after-race lines carry no TEAMS line, so the briefing's
  // teamsChampion badges it, as race week's TEAMS line does
  await expect(teams.getByRole("listitem").first()).toContainText("CHAMPION");
  const next = page.locator('section[aria-labelledby="next-race-heading"]');
  await expect(next).toContainText("ROUND 23 OF 23");
  // The name in two lines, as the hero's: the finale's over "The season finale", any other race's over "Grand Prix"
  await expect(next).toContainText("ABU DHABI THE SEASON FINALE");
  await expect(next).toContainText("YAS MARINA CIRCUIT · 5.281 KM · 16 TURNS");
  expect(await countdown(next)).toEqual(["06", "17", "00", "00"]);
  await expect(next).toContainText("Sun 6 Dec · 5:00 am PST");
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveScreenshot("home-after-race.png", { fullPage: true });
});

test("race week: the race's hero with its countdown, the sessions, the engineer and both tables", async ({
  page,
}) => {
  await openBriefing(page, "race-week-abu-dhabi", "2026-12-02T16:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ABU DHABI THE SEASON FINALE");
  await expect(hero(page)).toContainText("ROUND 23 OF 23 · FRI 4 TO SUN 6 DEC");
  await expect(hero(page)).toContainText("YAS MARINA CIRCUIT · 5.281 KM · 16 TURNS");
  expect(await countdown(hero(page))).toEqual(["03", "21", "00", "00"]);
  // The countdown is race week's story: the hero shows it or stats, never both (DESIGN.md)
  expect(await stats(hero(page))).toEqual([]);
  await expect(hero(page).getByRole("link", { name: "RACE WEEKEND" })).toHaveAttribute("href", "#weekend");

  const sessions = weekend(page).getByRole("listitem");
  await expect(sessions).toHaveCount(5);
  await expect(sessions.nth(0)).toContainText("FRI 4 DEC");
  await expect(sessions.nth(0)).toContainText("PRACTICE 1");
  await expect(sessions.nth(0)).toContainText("1:30 am");
  await expect(sessions.nth(0)).toContainText("NEXT");
  await expect(sessions.nth(4)).toContainText("RACE");
  await expect(weekend(page)).toContainText("ALL TIMES PST");

  // The hero and the sessions tell the RACE WEEK line, so the engineer says the rest (a story is said once)
  const lines = radio(page).getByRole("list", { name: "The briefing" }).getByRole("button");
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText("Antonelli is champion: 111 points clear.");
  await expect(radio(page)).not.toContainText("Race week: Abu Dhabi");

  await expect(drivers(page).getByRole("listitem").first()).toContainText("CHAMPION");
  const teams = page.locator('section[aria-labelledby="constructors-heading"]');
  await expect(teams.getByRole("listitem").first()).toContainText("MERCEDES");
  await expect(teams.getByRole("listitem").first()).toContainText("CHAMPION");
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveScreenshot("home-race-week.png", { fullPage: true });
});

// The page and the API deploy separately: a briefing from before teamsChampion badges the teams' champion from race
// week's TEAMS line, as it always did
test("race week from an API without teamsChampion badges the teams' champion from its TEAMS line", async ({ page }) => {
  await openChangedBriefing<{ teamsChampion?: string | null }>(
    page,
    "race-week-abu-dhabi",
    "2026-12-02T16:00:00Z",
    (b) => {
      const older = { ...b };
      delete older.teamsChampion;
      return older;
    },
  );
  const teams = page.locator('section[aria-labelledby="constructors-heading"]');
  await expect(teams.getByRole("listitem").first()).toContainText("MERCEDES");
  await expect(teams.getByRole("listitem").first()).toContainText("CHAMPION");
});

test("the off-season: the champion's hero, the final table and the title fight round by round", async ({ page }) => {
  await openBriefing(page, "off-season-2026", "2026-12-09T13:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ANTONELLI 2026 CHAMPION");
  await expect(hero(page)).toContainText("FINAL STANDINGS AFTER ROUND 23 OF 23");
  // Each number said once: the sentence his total and margin, the stats what it doesn't say
  await expect(hero(page)).toContainText("Antonelli finished the season on 445 points, 104 clear of Verstappen.");
  expect(await stats(hero(page))).toEqual([
    ["WINS", "10"],
    ["PODIUMS", "18"],
    ["STARTS ON POLE", "9"],
  ]);
  await expect(drivers(page)).toContainText("FINAL STANDINGS");
  await expect(drivers(page).getByRole("listitem").first()).toContainText("CHAMPION");
  // The code over the full name, as the other views' tables show it
  await expect(drivers(page).getByRole("listitem").first()).toContainText("Andrea Kimi Antonelli");
  await expect(drivers(page).getByRole("listitem").nth(1)).toContainText("Max Verstappen");

  // The hero tells the champion's line and the next-season panel the NEXT SEASON one (DESIGN.md call 6), so the
  // engineer says the rest, and the greeting shows once
  const lines = radio(page).getByRole("list", { name: "The briefing" }).getByRole("button");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Verstappen is second, 49 ahead of Russell.");
  await expect(lines.nth(1)).toContainText("Mercedes won the teams' title: 737 points.");
  const next = page.locator('section[aria-labelledby="next-race-heading"]');
  await expect(next).toContainText("NEXT SEASON");
  await expect(next).toContainText("2027's dates aren't in my data yet. I'll brief you.");
  await expect(hero(page)).not.toContainText("Radio check");

  // Each driver's points carry their chart line's legend mark, so a number matches its line (DESIGN.md: team
  // colour wherever a driver appears): a team-colour square, or a dashed bar for a teammate's dashed line
  await expect(titleFight(page).locator('svg[aria-label="Championship points progression"]')).toBeVisible();
  const marks = await titleFight(page)
    .getByRole("list", { name: "Points after round 23" })
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((item) => {
        const mark = item.querySelector<HTMLElement>('[aria-hidden="true"]');
        const style = mark ? getComputedStyle(mark) : null;
        return { text: item.textContent?.trim(), colour: style?.backgroundColor, dashes: style?.backgroundImage };
      }),
    );
  const mercedes = "rgb(39, 244, 210)";
  expect(marks).toEqual([
    { text: "ANT 445", colour: mercedes, dashes: "none" },
    { text: "VER 341", colour: "rgb(54, 113, 198)", dashes: "none" },
    {
      text: "RUS 292",
      colour: "rgba(0, 0, 0, 0)",
      dashes: expect.stringMatching(new RegExp(`^repeating-linear-gradient\\(90deg, ${mercedes.replace(/[()]/g, "\\$&")}`)),
    },
    { text: "NOR 286", colour: "rgb(255, 128, 0)", dashes: "none" },
    { text: "HAM 283", colour: "rgb(232, 0, 45)", dashes: "none" },
  ]);
  // The chart says its legend once, in that list
  await expect(titleFight(page).getByText("ANTONELLI", { exact: true })).toHaveCount(0);
  // Nothing on the page glows (DESIGN.md: no shadows for elevation)
  const glowing = await page.evaluate(
    () => [...document.querySelectorAll("main *")].filter((el) => getComputedStyle(el).boxShadow !== "none").length,
  );
  expect(glowing).toBe(0);
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveScreenshot("home-off-season.png", { fullPage: true });
});

// ── Cases the three views don't cover ────────────────────────────────────────

test("race week before 2027's opener counts down with no session times yet, over last season's final table", async ({
  page,
}) => {
  await openBriefing(page, "race-week-australia-2027", "2027-02-22T04:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("AUSTRALIAN GRAND PRIX");
  expect(await countdown(hero(page))).toEqual(["13", "00", "00", "00"]);
  await expect(weekend(page)).toContainText("The session times aren't out yet.");
  await expect(drivers(page)).toContainText("2026 FINAL STANDINGS");
  // A reigning champion is last season's, so this season's table gives no badge
  await expect(drivers(page).getByText("CHAMPION", { exact: true })).toHaveCount(0);
});

test("in round 1's week, while the engineer names a reigning champion, the page asks only for last season's table", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/standings/")) asked.push(new URL(req.url()).pathname);
  });
  await openBriefing(page, "race-week-australia-2027", "2027-02-22T04:00:00Z");
  await expect(drivers(page)).toContainText("2026 FINAL STANDINGS");
  expect(asked).toEqual(["/api/v1/standings/2026"]);
});

test("in round 1's week, once the opener's sprint is in, the page shows the new season's table", async ({ page }) => {
  // After the sprint the briefing names no reigning champion (lines.py), and 2027's first table has no Grand Prix
  // won yet
  const file = path.join(API(), "briefing/standings", "race-week-australia-2027.json");
  const saved = JSON.parse(await readFile(file, "utf8"));
  const sprint = [
    ["RUS", 8],
    ["ANT", 7],
    ["VER", 6],
  ] as const;
  const rows = sprint.map(([code, points], i) => ({
    ...saved.driver_standings.find((d: { driver_code: string }) => d.driver_code === code),
    position: i + 1,
    points,
    wins: 0,
  }));
  const opener = { season: 2027, round: 1, driver_standings: rows, constructor_standings: [] };
  const briefing = await savedBriefing<{ lines: { tag: string }[] }>("race-week-australia-2027");
  const afterSprint = { ...briefing, lines: briefing.lines.filter((l) => l.tag !== "TITLE" && l.tag !== "TEAMS") };
  await routeData(page, "race-week-australia-2027");
  await page.route("**/api/v1/standings/2027", (route) => route.fulfill({ json: opener }));
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ json: afterSprint }));
  await page.clock.setFixedTime(new Date("2027-02-22T04:00:00Z"));
  await page.goto("/");
  await expect(drivers(page)).toContainText("AFTER ROUND 1 OF 23");
  await expect(drivers(page).getByRole("listitem").first()).toContainText("RUS");
  await expect(drivers(page)).not.toContainText("2026 FINAL STANDINGS");
  await expect(drivers(page).getByText("CHAMPION", { exact: true })).toHaveCount(0);
});

test("standings from before the race give the win count and the badge a miss, never an older table's", async ({
  page,
}) => {
  const file = path.join(API(), "briefing/standings", "after-race-qatar.json");
  const older = { ...JSON.parse(await readFile(file, "utf8")), round: 21 };
  await page.route("**/api/v1/races/195", (route) => route.fulfill({ path: path.join(API(), "races-195-run.json") }));
  await page.route("**/api/v1/standings/*", (route) => route.fulfill({ json: older }));
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", "after-race-qatar.json") }),
  );
  await page.clock.setFixedTime(new Date("2026-11-29T20:00:00Z"));
  await page.goto("/");
  await expect(hero(page)).toContainText("Antonelli won from second on the grid, 31.476 seconds ahead of Russell.");
  await expect(drivers(page)).toContainText("AFTER ROUND 21 OF 23");
  await expect(drivers(page).getByText("CHAMPION", { exact: true })).toHaveCount(0);
});

test("standings stored after the round's sprint, before its Grand Prix, give no win count and no badge", async ({
  page,
}) => {
  // The same round, a win short: Jolpica counts Grand Prix wins only, so this table lacks the race just run
  const file = path.join(API(), "briefing/standings", "after-race-qatar.json");
  const saved = JSON.parse(await readFile(file, "utf8"));
  const afterSprint = {
    ...saved,
    driver_standings: saved.driver_standings.map((d: { driver_code: string; wins: number }) =>
      d.driver_code === "ANT" ? { ...d, wins: d.wins - 1 } : d,
    ),
  };
  await page.route("**/api/v1/races/195", (route) => route.fulfill({ path: path.join(API(), "races-195-run.json") }));
  await page.route("**/api/v1/standings/*", (route) => route.fulfill({ json: afterSprint }));
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", "after-race-qatar.json") }),
  );
  await page.clock.setFixedTime(new Date("2026-11-29T20:00:00Z"));
  await page.goto("/");
  await expect(hero(page)).toContainText("Antonelli won from second on the grid, 31.476 seconds ahead of Russell.");
  await expect(drivers(page)).toContainText("AFTER ROUND 22 OF 23");
  await expect(drivers(page).getByText("CHAMPION", { exact: true })).toHaveCount(0);
});

/** The off-season example's fields the changed copies below touch. */
interface OffSeason {
  generatedAt: string;
  meta: string;
  picture: { afterRound: number; drivers: unknown[] };
}

test("an off-season whose standings stop short of the last round shows the season, not a champion", async ({
  page,
}) => {
  await openChangedBriefing<OffSeason>(page, "off-season-2026", "2026-12-09T13:00:00Z", (b) => ({
    ...b,
    meta: "Standings after round 22 of 23",
    picture: { ...b.picture, afterRound: 22 },
  }));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("THE 2026 SEASON");
  await expect(hero(page)).toContainText("OFF-SEASON");
  await expect(hero(page).getByText("CHAMPION", { exact: true })).toHaveCount(0);
  await expect(drivers(page).getByText("CHAMPION", { exact: true })).toHaveCount(0);
  // The plain hero tells no line, so the engineer keeps the champion's; the greeting stays in TEAM RADIO
  await expect(radio(page)).toContainText("Antonelli is the 2026 champion.");
  await expect(hero(page)).not.toContainText("Radio check");
});

// A round without results leaves podiums and poles uncounted (the API sends null): all three stats or none
test("an off-season with podiums and poles uncounted shows no stats, and the engineer's line says his wins", async ({
  page,
}) => {
  await openChangedBriefing<OffSeason>(page, "off-season-2026", "2026-12-09T13:00:00Z", (b) => ({
    ...b,
    picture: {
      ...b.picture,
      drivers: b.picture.drivers.map((d) => ({ ...(d as object), podiums: null, poles: null })),
    },
  }));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ANTONELLI 2026 CHAMPION");
  await expect(hero(page)).toContainText("Antonelli has 10 wins and 445 points after round 23, 104 clear of Verstappen.");
  expect(await stats(hero(page))).toEqual([]);
});

// The page and the API deploy separately: a briefing from before the title fight carried names still renders
test("an off-season briefing without the drivers' full names shows their surnames in the final table", async ({
  page,
}) => {
  await openChangedBriefing<OffSeason>(page, "off-season-2026", "2026-12-09T13:00:00Z", (b) => ({
    ...b,
    picture: { ...b.picture, drivers: b.picture.drivers.map((d) => ({ ...(d as object), name: undefined })) },
  }));
  await expect(drivers(page).getByRole("listitem").first()).toContainText("Antonelli");
  await expect(drivers(page).getByRole("listitem").first()).not.toContainText("Andrea Kimi");
  await expect(drivers(page).getByRole("listitem")).toHaveCount(5);
});

// Under TEAM RADIO the next race's panel says the calendar didn't load, so the column leaves no hole; never NEXT SEASON,
// since a calendar that didn't load says nothing of what's ahead
test("after a race with rounds to go, a calendar that didn't load says so in the next race's place", async ({
  page,
}) => {
  await page.route("**/api/v1/seasons/*/races", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
  const calendar = page.waitForResponse((r) => /\/api\/v1\/seasons\/\d+\/races$/.test(r.url()));
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  expect((await calendar).status()).toBe(500);
  await expect(drivers(page)).toContainText("AFTER ROUND 22 OF 23");
  const next = page.locator('section[aria-labelledby="next-race-heading"]');
  await expect(next).toContainText("The next race didn't load.");
  await expect(next).toContainText("NEXT RACE");
  await expect(next).not.toContainText("NEXT SEASON");
});

test("after the season's last race, a calendar that didn't load still shows the next-season panel", async ({ page }) => {
  await page.route("**/api/v1/seasons/*/races", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
  await openBriefing(page, "after-race-abu-dhabi", "2026-12-06T18:00:00Z");
  const next = page.locator('section[aria-labelledby="next-race-heading"]');
  await expect(next).toContainText("NEXT SEASON");
  await expect(next).toContainText("The next calendar isn't in yet.");
});

// The after-race briefing carries no NEXT SEASON line, so after the finale the page asks for next season's calendar
// itself; a season with no races on file answers 404, as the API does
const OPENER_2027 = {
  id: 2001,
  season: 2027,
  round: 1,
  name: "Australian Grand Prix",
  date: "2027-03-07",
  local_date: "2027-03-07",
  time: "04:00:00",
  url: null,
  circuit: { name: "Albert Park Grand Prix Circuit", location: "Melbourne", country: "Australia", lat: -37.85, lng: 144.97 },
  winner: null,
};

test("after the season's last race, with next season's calendar in, the next-race panel shows its opener", async ({
  page,
}) => {
  await page.route("**/api/v1/seasons/2027/races", (route) =>
    route.fulfill({ json: [OPENER_2027, { ...OPENER_2027, id: 2002, round: 2, name: "Chinese Grand Prix" }] }),
  );
  await openBriefing(page, "after-race-abu-dhabi", "2026-12-06T18:00:00Z");
  const next = page.locator('section[aria-labelledby="next-race-heading"]');
  await expect(next).toContainText("NEXT RACE");
  await expect(next).toContainText("ROUND 1 OF 2");
  await expect(next).toContainText("AUSTRALIAN");
  await expect(next).not.toContainText("isn't in yet");
});

test("after the season's last race, a next season with no races on file shows the next-season panel", async ({
  page,
}) => {
  const asked = page.waitForResponse((r) => r.url().endsWith("/api/v1/seasons/2027/races"));
  await page.route("**/api/v1/seasons/2027/races", (route) =>
    route.fulfill({ status: 404, json: { detail: "Season 2027 not found" } }),
  );
  await openBriefing(page, "after-race-abu-dhabi", "2026-12-06T18:00:00Z");
  expect((await asked).status()).toBe(404);
  const next = page.locator('section[aria-labelledby="next-race-heading"]');
  await expect(next).toContainText("NEXT SEASON");
  await expect(next).toContainText("The next calendar isn't in yet.");
});

test("a race weekend across a clock change gives each session its own zone", async ({ page }) => {
  type Example = { picture: { sessions: { startText: string | null }[] } };
  await openChangedBriefing<Example>(page, "race-week-abu-dhabi", "2026-12-02T16:00:00Z", (b) => {
    // Read where the clocks change on race day: Friday's times in daylight time, Sunday's in standard
    b.picture.sessions[0].startText = "Fri 4 Dec, 1:30 am PDT";
    return b;
  });
  await expect(weekend(page)).not.toContainText("ALL TIMES");
  await expect(weekend(page)).toContainText("1:30 am PDT");
  await expect(weekend(page)).toContainText("5:00 am PST");
});

test("with next season's calendar in, the off-season's panel says when it starts", async ({ page }) => {
  await openBriefing(page, "off-season-2027-calendar-in", "2027-01-10T13:00:00Z");
  const next = page.locator('section[aria-labelledby="next-race-heading"]');
  await expect(next).toContainText("2027 starts Sat 6 Mar in Melbourne.");
  await expect(next).toContainText("Round 1 is the Australian Grand Prix");
  await expect(radio(page)).not.toContainText("2027 starts");
});

test("a title fight with no drivers says its chart isn't ready, and the table and champion come from the standings", async ({
  page,
}) => {
  await openChangedBriefing<OffSeason>(page, "off-season-2026", "2026-12-09T13:00:00Z", (b) => ({
    ...b,
    picture: { ...b.picture, drivers: [] },
  }));
  await expect(titleFight(page)).toContainText("The round-by-round chart isn't ready yet.");
  await expect(titleFight(page).locator("svg")).toHaveCount(0);
  // The chart is optional; the season's final table isn't
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ANTONELLI 2026 CHAMPION");
  // With no title fight there are no season counts, so the engineer's line tells wins, total and margin together
  await expect(hero(page)).toContainText("Antonelli has 10 wins and 445 points after round 23, 104 clear of Verstappen.");
  expect(await stats(hero(page))).toEqual([]);
  await expect(drivers(page)).toContainText("FINAL STANDINGS");
  await expect(drivers(page)).toContainText("2026 · AFTER ROUND 23 OF 23");
  await expect(drivers(page).getByRole("listitem").first()).toContainText("CHAMPION");
  await expect(drivers(page).getByRole("listitem").first()).toContainText("Andrea Kimi Antonelli");
});

test("a title fight with no drivers and another season's standings shows no table and no champion", async ({
  page,
}) => {
  await openChangedBriefing<OffSeason>(page, "off-season-2026", "2026-12-09T13:00:00Z", (b) => ({
    ...b,
    picture: { ...b.picture, season: 2025, drivers: [] },
  }));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("THE 2026 SEASON");
  await expect(drivers(page)).toContainText("The standings didn't load.");
  await expect(drivers(page).getByRole("listitem")).toHaveCount(0);
});

test("a line opens its detail and closes it again", async ({ page }) => {
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  const line = page.getByRole("button", { name: /Lindblad retired after 12 laps/ });
  const detail = page.getByText("Retired in Lusail: Lindblad (RB F1 Team) after 12 of 57 laps", { exact: false });
  await expect(line).toHaveAttribute("aria-expanded", "false");
  await expect(detail).toBeHidden();
  await line.click();
  await expect(line).toHaveAttribute("aria-expanded", "true");
  await expect(detail).toBeVisible();
  await line.click();
  await expect(line).toHaveAttribute("aria-expanded", "false");
  await expect(detail).toBeHidden();
});

// ── The engineer ─────────────────────────────────────────────────────────────

test("the page asks the chat nothing until someone does, and a chip goes alone, even after a typed question", async ({
  page,
}) => {
  const asked: { message: string; history: unknown[]; time_zone?: string; chip?: boolean }[] = [];
  await page.route("**/api/v1/chat", (route) => {
    asked.push(route.request().postDataJSON());
    const events = [
      { type: "sources", data: [], knowledge_level: "beginner", retrieval: "vector" },
      { type: "token", data: "Lights out is at 8:00 am on Sunday." },
      { type: "done" },
    ];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("QATAR GRAND PRIX");
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);

  // A typed question first, so the thread holds an exchange a chip could carry
  await page.getByRole("textbox", { name: "Ask the race engineer" }).fill("Who is on pole?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("Lights out is at 8:00 am on Sunday.");
  await page.getByRole("button", { name: "When does the race start?" }).click();
  await expect.poll(() => asked.length).toBe(2);
  // The chip goes alone and flagged; both carry the reader's zone, as every chat question does (use-chat.ts)
  expect(asked).toEqual([
    { message: "Who is on pole?", history: [], time_zone: "America/Los_Angeles" },
    { message: "When does the race start?", history: [], time_zone: "America/Los_Angeles", chip: true },
  ]);
});

test("Send on an empty box puts the cursor in it and asks nothing", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/api/v1/chat", (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  const send = radio(page).getByRole("button", { name: "Send" });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(radio(page).getByRole("textbox", { name: "Ask the race engineer" })).toBeFocused();
  expect(asked).toEqual([]);
});

// A screen reader hears an answer once it's whole (aria-busy on the log while it streams) and hears a failed
// question (role="alert"); Send is off while an answer comes in and looks it, as the chips do
test("while an answer comes in the answers are busy and Send is off, and a failed question is announced", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let asks = 0;
  await page.route("**/api/v1/chat", async (route) => {
    asks += 1;
    if (asks > 1) return route.fulfill({ status: 500, json: { detail: "down" } });
    await held;
    const events = [{ type: "token", data: "Lights out is at 8:00 am on Sunday." }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  const box = radio(page).getByRole("textbox", { name: "Ask the race engineer" });
  const send = radio(page).getByRole("button", { name: "Send" });
  const face = (el: Locator) => el.locator("span").first().evaluate((node) => getComputedStyle(node).backgroundColor);
  const ready = await face(send);

  await box.fill("Who is on pole?");
  await send.click();
  // Off Send, so its face shows its state, not its hover
  await page.mouse.move(0, 0);
  const log = radio(page).getByRole("log", { name: "Answers" });
  await expect(log).toHaveAttribute("aria-busy", "true");
  await expect(send).toBeDisabled();
  // raised-2, as a chip that's off
  await expect.poll(() => face(send)).toBe("rgb(31, 35, 44)");

  release();
  await expect(log).toContainText("Lights out is at 8:00 am on Sunday.");
  await expect(log).toHaveAttribute("aria-busy", "false");
  await expect(send).toBeEnabled();
  await expect.poll(() => face(send)).toBe(ready);

  await box.fill("And the weather?");
  await send.click();
  await expect(radio(page).getByRole("alert")).toHaveText(
    "Can't reach PitWall's race engineer right now. Try again in a minute.",
  );
});

// The API can answer 200 and then fail inside the stream (an error event, backend/app/api/routes/chat.py). That's
// announced as a failed question is, and said once: in the alert, not in the answers too. An answer that never
// started leaves the answers; one cut off part-way keeps what came through.
test("an answer that ends in an error is announced once, and a part-way answer keeps its text", async ({ page }) => {
  const busy = "PitWall is busy right now. Try again in a minute.";
  const cut = "The answer was cut off. Please ask again.";
  let asks = 0;
  await page.route("**/api/v1/chat", (route) => {
    asks += 1;
    const sources = { type: "sources", data: [], knowledge_level: "beginner", retrieval: "vector" };
    const events =
      asks === 1
        ? [sources, { type: "error", data: busy }]
        : [sources, { type: "token", data: "Lights out is at 8:00 am" }, { type: "error", data: cut }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  const box = radio(page).getByRole("textbox", { name: "Ask the race engineer" });
  const send = radio(page).getByRole("button", { name: "Send" });
  const log = radio(page).getByRole("log", { name: "Answers" });
  const alert = radio(page).getByRole("alert");

  await box.fill("Who is on pole?");
  await send.click();
  await expect(alert).toHaveText(busy);
  // Only the question is left: no empty answer, no "No answer came back", no second copy of the sentence
  await expect(log).toHaveText("Who is on pole?");
  await expect(send).toBeEnabled();

  await box.fill("When is lights out?");
  await send.click();
  await expect(alert).toHaveText(cut);
  await expect(log).toContainText("Lights out is at 8:00 am");
  await expect(log).not.toContainText(cut);
  await expect(log).not.toContainText(busy);
});

// A refusal for too many questions reads as the engineer's own sentence, never the API's text. The API refuses
// for a minute or for the day, and the page can't tell which, so the sentence promises neither.
test("a question refused for too many asks reads as the engineer's sentence", async ({ page }) => {
  await page.route("**/api/v1/chat", (route) =>
    route.fulfill({ status: 429, json: { detail: "Rate limit exceeded: 10 per 1 minute" } }),
  );
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  await radio(page).getByRole("textbox", { name: "Ask the race engineer" }).fill("Who is on pole?");
  await radio(page).getByRole("button", { name: "Send" }).click();
  await expect(radio(page).getByRole("alert")).toHaveText("I've had too many questions for now. Try again later.");
});

test("the top bar's ASK THE ENGINEER jumps to the question box", async ({ page }) => {
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  const ask = page.getByRole("banner").getByRole("link", { name: /ask/i }).filter({ visible: true });
  await expect(ask).toHaveAttribute("href", "#ask");
  await ask.click();
  await expect(page).toHaveURL(/#ask$/);
  await expect(page.getByRole("textbox", { name: "Ask the race engineer" })).toBeInViewport();
});

test("the hero's ASK ABOUT THIS RACE jumps to the question box and puts the cursor in it", async ({ page }) => {
  await openBriefing(page, "race-week-abu-dhabi", "2026-12-02T16:00:00Z");
  await hero(page).getByRole("link", { name: "ASK ABOUT THIS RACE" }).click();
  await expect(page).toHaveURL(/#ask$/);
  const input = page.getByRole("textbox", { name: "Ask the race engineer" });
  await expect(input).toBeFocused();
  await expect(input).toBeInViewport();
});

// While the briefing can't load the homepage holds no question box, so ASK opens the chat, which still works
test("the top bar's ASK opens the chat while the briefing can't load", async ({ page }) => {
  await routeData(page, "race-week-qatar");
  await page.route(/\/api\/v1\/briefing(\?.*)?$/, (route) => route.abort("failed"));
  await page.goto("/");
  await expect(page.getByTestId("data-link-down")).toContainText("DATA LINK LOST");
  const ask = page.getByRole("banner").getByRole("link", { name: /ask/i }).filter({ visible: true });
  await ask.click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByPlaceholder("ASK YOUR RACE ENGINEER...")).toBeVisible();
});

// Option A's board slants the send button's left end only, so its right edge sits flush with the panel's; the
// fill is on a face inside the button, which keeps the button's focus ring unclipped
test("the send button's red face slants its left end only, as option A's board draws it", async ({ page }) => {
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  const send = page.getByRole("button", { name: "Send" });
  await expect(send).toBeVisible();
  const clip = await send.evaluate((el) => ({
    button: getComputedStyle(el).clipPath,
    face: el.firstElementChild ? getComputedStyle(el.firstElementChild).clipPath : "none",
  }));
  expect(clip).toEqual({ button: "none", face: "polygon(8px 0px, 100% 0px, 100% 100%, 0px 100%)" });
});

// ── Asking again ─────────────────────────────────────────────────────────────

test("an open page waiting on a result asks again within 5 minutes and shows the podium", async ({ page }) => {
  let asks = 0;
  await page.route("**/api/v1/standings/*", (route) =>
    route.fulfill({ path: path.join(API(), "briefing/standings", "after-race-las-vegas.json") }),
  );
  await page.route("**/api/v1/briefing**", (route) => {
    asks += 1;
    const example = asks === 1 ? "results-soon-las-vegas" : "after-race-las-vegas";
    return route.fulfill({ path: path.join(API(), "briefing", `${example}.json`) });
  });
  await page.clock.install({ time: new Date("2026-11-22T07:00:00Z") });
  await page.goto("/");
  await expect(hero(page).getByText("RESULTS SOON", { exact: true })).toBeVisible();
  await page.clock.fastForward("05:01");
  await expect(page.getByRole("link", { name: "FULL RESULT" })).toBeVisible();
  expect(asks).toBe(2);
});

/** The race-week example's fields the changed copies below touch. */
interface RaceWeek {
  phase: string | null;
  generatedAt: string;
  validUntil: string | null;
  picture: { sessions: { state: string }[] };
}

/**
 * Qatar's race week as the API would answer at `at`: each session's tag in weekend order, the phase, and the next
 * moment the clock alone changes the page (validUntil: a session starting or ending).
 */
async function qatarAt(at: string, states: string[], validUntil: string, phase = "countdown"): Promise<RaceWeek> {
  const briefing = await savedBriefing<RaceWeek>("race-week-qatar");
  briefing.picture.sessions.forEach((s, i) => {
    s.state = states[i];
  });
  return { ...briefing, phase, generatedAt: at, validUntil };
}

/**
 * Open a briefing with the clock paused at `at` as it arrives, so the page's timers run only as far as the test
 * moves the clock. Each later ask gets `later(ask)`: a briefing, or "down" to fail it. Returns the asks so far.
 */
async function openPausedAt<T>(page: Page, at: string, first: T, later: (ask: number) => T | "down", example: string) {
  await routeData(page, example);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asks = 0;
  await page.route("**/api/v1/briefing**", async (route) => {
    asks += 1;
    if (asks === 1) {
      await held;
      return route.fulfill({ json: first });
    }
    const answer = later(asks);
    return answer === "down" ? route.abort() : route.fulfill({ json: answer });
  });
  await page.clock.install({ time: new Date(Date.parse(at) - 60_000) });
  // Only until the page starts: a held answer waits on real time, and the API client gives up after 5 real seconds
  // (lib/api-client.ts), which a slow first load could pass, failing the ask
  await page.goto("/", { waitUntil: "commit" });
  await page.clock.pauseAt(new Date(at));
  release();
  return () => asks;
}

/** Move the paused clock on to `seconds` after `at`; a timer due on the way fires once, as when a laptop wakes. */
async function pauseAfter(page: Page, at: string, seconds: number) {
  await page.clock.pauseAt(new Date(Date.parse(at) + seconds * 1000));
}

/** Step the paused clock a frame at a time until `ready` has `count` elements: the page's timers run only when it moves. */
async function stepUntil(page: Page, ready: Locator, count: number) {
  await expect(async () => {
    await page.clock.runFor(16);
    await expect(ready).toHaveCount(count, { timeout: 250 });
  }).toPass({ timeout: 10_000 });
}

test("the race week countdown ticks each second", async ({ page }) => {
  const at = "2026-12-02T16:00:00Z";
  const saved = await savedBriefing<RaceWeek>("race-week-abu-dhabi");
  await openPausedAt(page, at, saved, () => saved, "race-week-abu-dhabi");
  const boxes = hero(page).getByRole("timer", { name: "Time to the race" }).locator("[data-value]");
  await stepUntil(page, boxes, 4);
  // Stepping to the page's first frames moves the clock a few milliseconds past 3 days 21 hours, so it may read 20:59:59
  await expect(boxes).toHaveText(["03", /^2[01]$/, /^\d\d$/, /^\d\d$/]);
  await expect(hero(page).getByRole("timer")).toContainText("SEC");

  // Each second the SEC box steps down by exactly one, without a new briefing
  const sec = boxes.nth(3);
  for (let i = 0; i < 3; i += 1) {
    const before = Number(await sec.textContent());
    await page.clock.runFor(1000);
    await expect(sec).toHaveText(String((before + 59) % 60).padStart(2, "0"));
  }
  await expect(boxes.first()).toHaveText("03");
});

test("the race week hero draws the circuit large: up to 520px beside the words, most of the band above them", async ({
  page,
}) => {
  // Dec 2: Yas Marina, a tall track, took about 110 × 245px of a 750px slab in a 4:3 box; the drawings are square
  await openBriefing(page, "race-week-abu-dhabi", "2026-12-02T16:00:00Z");
  const outline = hero(page).locator("[data-outline]").filter({ visible: true });
  await expect(outline).toHaveCount(1);
  const box = await outline.boundingBox();
  const track = await outline.locator("path").first().boundingBox();
  if (!box || !track) throw new Error("the outline isn't on screen");
  expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
  if ((page.viewportSize()?.width ?? 1440) >= 1200) {
    expect(box.width).toBeGreaterThanOrEqual(500);
    expect(track.height).toBeGreaterThanOrEqual(400);
  } else {
    expect(box.height).toBeGreaterThanOrEqual(210);
    expect(track.height).toBeGreaterThanOrEqual(170);
  }
});

// The words' column wraps its lines at 760px after the 40px gutter, so any name can run to its right edge (x=800 up to
// 1440px wide; 2026's names reach 783): the drawn track, stroke included, stays right of that edge, not just right
// of today's words. Dec 2 review: from 1200 to about 1320px the square could reach under them.
for (const width of [1200, 1280]) {
  test(`at ${width}px, the race week circuit stays right of the words, with the widest drawing and the longest names`, async ({
    page,
  }, testInfo) => {
    // floor-ok: it sets its own width, so it runs in the 1440 project only (the brief asked for one run per width)
    test.skip(testInfo.project.name !== "w1440", "one desktop run is enough: the test sets its own width");
    await page.setViewportSize({ width, height: 900 });
    type RaceWeekName = { title: string; picture: { circuit: string } };
    // Zandvoort's drawing is the widest (470 of its 500 units, from 15 in). Of 2026's names, the Bahrain Grand Prix in
    // Malaysia reaches furthest at 1200px (777) and the United States at 1280px (783)
    for (const title of ["Bahrain Grand Prix in Malaysia", "United States Grand Prix"]) {
      await openChangedBriefing<RaceWeekName>(page, "race-week-abu-dhabi", "2026-12-02T16:00:00Z", (b) => ({
        ...b,
        title,
        picture: { ...b.picture, circuit: "Circuit Park Zandvoort" },
      }));
      await expect(hero(page)).toContainText("CIRCUIT PARK ZANDVOORT");
      await page.evaluate(() => document.fonts.ready);
      const column = hero(page).getByRole("heading", { level: 1 }).locator("xpath=..");
      const edge = await column.boundingBox();
      // The furthest right any of the column's text reaches
      const words = await column.evaluate((el) => {
        let right = 0;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) right = Math.max(right, rect.right);
        }
        return right;
      });
      const track = await hero(page).locator("[data-outline]").filter({ visible: true }).locator("path").first().boundingBox();
      if (!edge || !track) throw new Error("the words or the outline aren't on screen");
      const columnRight = edge.x + edge.width;
      expect(words, `${title}: the words stay in their column`).toBeLessThanOrEqual(columnRight);
      expect(track.x, `${title}: the track starts right of the column (${columnRight}px)`).toBeGreaterThan(columnRight);
    }
  });
}

// Dec 10 review: at 1440px TEAM RADIO ended 220 to 500px above the panels beside it, leaving a hole under the
// engineer. From 1100px the two columns end level, and a table stretched to get there spreads its rows down to its
// FULL STANDINGS link rather than leaving a gap above it. The test sets its own widths, so each project runs the same
// check
test("from 1100px, TEAM RADIO's column and the championships' end level in every view, with no gap in a table", async ({
  page,
}) => {
  for (const width of [1100, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const views = [
      // After a race the next race's place says "Loading" until the calendar is in: wait for the race itself
      { example: "after-race-qatar", at: "2026-11-29T20:00:00Z", ready: "next-race-heading", text: "ROUND 23 OF 23" },
      { example: "race-week-abu-dhabi", at: "2026-12-02T16:00:00Z", ready: "constructors-heading", text: "" },
      { example: "off-season-2026", at: "2026-12-09T13:00:00Z", ready: "next-race-heading", text: "" },
    ];
    for (const { example, at, ready, text } of views) {
      await openBriefing(page, example, at);
      await expect(page.locator(`section[aria-labelledby="${ready}"]`)).toBeVisible();
      await expect(page.locator(`section[aria-labelledby="${ready}"]`)).toContainText(text);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      const layout = await radio(page).evaluate((radioPanel) => {
        const grid = radioPanel.parentElement?.parentElement;
        if (!grid) throw new Error("TEAM RADIO isn't in the grid");
        const x = radioPanel.getBoundingClientRect().left;
        const panels = [...grid.querySelectorAll<HTMLElement>(":scope > div > section")];
        const left = panels.filter((p) => Math.abs(p.getBoundingClientRect().left - x) < 1);
        const right = panels.filter((p) => !left.includes(p));
        const foot = (ps: HTMLElement[]) => Math.max(...ps.map((p) => p.getBoundingClientRect().bottom));
        // In each table, the space between its last row and its FULL STANDINGS link
        const gaps = right.flatMap((p) => {
          const row = p.querySelector("ol > li:last-child");
          const link = p.querySelector(":scope > a");
          return row && link ? [link.getBoundingClientRect().top - row.getBoundingClientRect().bottom] : [];
        });
        return { left: foot(left), right: foot(right), columns: [left.length, right.length], gaps };
      });
      expect(layout.columns[0], `${example} at ${width}px: TEAM RADIO's column`).toBeGreaterThanOrEqual(2);
      expect(layout.columns[1], `${example} at ${width}px: the championships' column`).toBe(2);
      expect(Math.abs(layout.left - layout.right), `${example} at ${width}px: the columns end level`).toBeLessThanOrEqual(1);
      expect(layout.gaps.length, `${example} at ${width}px: the tables`).toBeGreaterThanOrEqual(1);
      for (const gap of layout.gaps) expect(Math.abs(gap), `${example} at ${width}px: a table's last row meets its link`).toBeLessThanOrEqual(1);
    }
  }
});

test("the four countdown boxes fit a 360px phone, in the hero and the next race panel", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const fits = async (scope: Locator) => {
    const timer = scope.getByRole("timer", { name: "Time to the race" });
    await expect(timer.locator("[data-value]")).toHaveCount(4);
    const box = await timer.evaluate((el) => {
      const last = el.lastElementChild?.getBoundingClientRect();
      return { scroll: el.scrollWidth, client: el.clientWidth, right: last?.right ?? 0, page: innerWidth };
    });
    expect(box.scroll).toBeLessThanOrEqual(box.client);
    expect(box.right).toBeLessThanOrEqual(box.page - 16);
  };

  await openBriefing(page, "race-week-abu-dhabi", "2026-12-02T16:00:00Z");
  await fits(hero(page));
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  await fits(page.locator('section[aria-labelledby="next-race-heading"]'));
});

// A session's tags hold only until the briefing's validUntil, its next session start or end. The page asks again at
// most once a minute and keeps its briefing through a failed ask, so at that moment it stops showing LIVE and NEXT
// on its own clock and says it's updating, until a newer briefing comes (DESIGN.md: no LIVE label outside a session)
test("past its validUntil, race week drops its LIVE and NEXT tags until a newer briefing, even when an ask fails", async ({
  page,
}) => {
  const at = "2026-11-27T17:59:30Z"; // 30 s before Practice 2's scheduled end
  const live = await qatarAt(at, ["done", "live", "next", "later", "later"], "2026-11-27T18:00:00Z");
  const newer = await qatarAt("2026-11-27T18:01:30Z", ["done", "done", "next", "later", "later"], "2026-11-28T14:30:00Z");
  const asks = await openPausedAt(page, at, live, (ask) => (ask === 2 ? "down" : newer), "race-week-qatar");
  const sessions = weekend(page).getByRole("listitem");
  const tag = (text: string) => weekend(page).getByText(text, { exact: true });
  const heading = (name: string) => weekend(page).getByRole("heading", { level: 2, name, exact: true });

  await stepUntil(page, tag("LIVE"), 1);
  // Before its validUntil, the tags stand
  await pauseAfter(page, at, 29);
  await expect(sessions.nth(1)).toContainText("LIVE");
  await expect(weekend(page).locator("[data-dot]")).toHaveCount(1);
  await expect(sessions.nth(2)).toContainText("NEXT");
  await expect(heading("BEFORE THE RACE")).toBeVisible();

  // Past it, before the page may ask again: LIVE and NEXT go, while DONE, the times and the countdown stay
  await pauseAfter(page, at, 31);
  await stepUntil(page, heading("BEFORE THE RACE · UPDATING"), 1);
  await expect(tag("LIVE")).toHaveCount(0);
  await expect(weekend(page).locator("[data-dot]")).toHaveCount(0);
  await expect(tag("NEXT")).toHaveCount(0);
  await expect(sessions.nth(0)).toContainText("DONE");
  await expect(sessions.nth(1)).toContainText("9:00 am");
  await expect(page.getByRole("timer", { name: "Time to the race" })).toBeVisible();
  expect(asks()).toBe(1);

  // The next ask fails: the page keeps its briefing, and still says it's updating
  await pauseAfter(page, at, 61);
  await expect.poll(asks).toBe(2);
  await page.clock.runFor(100);
  await expect(heading("BEFORE THE RACE · UPDATING")).toBeVisible();
  await expect(tag("LIVE")).toHaveCount(0);

  // A newer briefing brings its tags back
  await pauseAfter(page, at, 125);
  await expect.poll(asks).toBe(3);
  await stepUntil(page, heading("BEFORE THE RACE"), 1);
  await expect(sessions.nth(1)).toContainText("DONE");
  await expect(sessions.nth(2)).toContainText("NEXT");
});

test("past its validUntil, RACE UNDER WAY gives way to UPDATING", async ({ page }) => {
  const at = "2026-11-29T17:59:30Z"; // 30 s before the race's scheduled end
  const live = await qatarAt(at, ["done", "done", "done", "done", "live"], "2026-11-29T18:00:00Z", "under_way");
  await openPausedAt(page, at, live, () => "down", "race-week-qatar");
  const text = (shown: string) => hero(page).getByText(shown, { exact: true });

  await stepUntil(page, text("RACE UNDER WAY"), 1);
  await pauseAfter(page, at, 29);
  await expect(text("RACE UNDER WAY")).toBeVisible();
  await expect(weekend(page).getByText("LIVE", { exact: true })).toBeVisible();

  await pauseAfter(page, at, 31);
  await stepUntil(page, text("UPDATING"), 1);
  await expect(text("RACE UNDER WAY")).toHaveCount(0);
  await expect(weekend(page).getByText("LIVE", { exact: true })).toHaveCount(0);
  await expect(text("Lights out Sun 29 Nov · 8:00 am PST")).toBeVisible();
  await expect(weekend(page).getByText("DONE", { exact: true })).toHaveCount(4);
});

// Back on the homepage from another page after a session ended, the page starts from the briefing it kept; or the
// briefing arrives already past its validUntil. Either way LIVE and NEXT never reach the page, not even for a frame.
test("a briefing already past its validUntil says it's updating from its first paint, with no LIVE or NEXT shown", async ({
  page,
}) => {
  const briefing = await qatarAt("2026-11-27T17:59:30Z", ["done", "live", "next", "later", "later"], "2026-11-27T18:00:00Z");
  // Counts every LIVE or NEXT tag and live dot ever added to the page's sessions or hero, however soon it goes again
  // (the top bar's LIVE link isn't one)
  await page.addInitScript(() => {
    const seen = { tags: 0 };
    Object.assign(window, { seenTags: seen });
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          for (const el of [node, ...node.querySelectorAll("*")]) {
            if (!el.closest('#weekend, section[aria-labelledby="hero-heading"]')) continue;
            const text = el.childElementCount === 0 ? (el.textContent ?? "").trim() : "";
            if (el.hasAttribute("data-dot") || text === "LIVE" || text === "NEXT") seen.tags += 1;
          }
        }
    }).observe(document, { childList: true, subtree: true });
  });
  await routeData(page, "race-week-qatar");
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ json: briefing }));
  await page.clock.setFixedTime(new Date("2026-11-27T18:00:31Z"));
  await page.goto("/");
  await expect(weekend(page).getByRole("heading", { level: 2, name: "BEFORE THE RACE · UPDATING", exact: true })).toBeVisible();
  await expect(weekend(page)).toContainText("DONE");
  expect(await page.evaluate(() => (window as unknown as { seenTags: { tags: number } }).seenTags.tags)).toBe(0);
});

test("a podium row keeps where he started whole when the team name is long", async ({ page }) => {
  type Podium = { picture: { podium: { team: string; grid: number }[] } };
  await openChangedBriefing<Podium>(page, "after-race-qatar", "2026-11-29T20:00:00Z", (b) => ({
    ...b,
    picture: {
      ...b.picture,
      podium: b.picture.podium.map((p, i) => (i === 2 ? { ...p, team: "Cadillac F1 Team", grid: 19 } : p)),
    },
  }));
  const third = hero(page).getByRole("list", { name: "Podium" }).getByRole("listitem").nth(2);
  const from = third.getByText("· from P19");
  await expect(from).toBeVisible();
  // Only the team name gives way: the text holding the grid slot isn't cut (a truncated line is wider inside than out)
  expect(await from.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

for (const width of [360, 390]) {
  test(`on a ${width}px phone, a podium row's start from the pit lane stays clear of the time`, async ({
    page,
  }, testInfo) => {
    // floor-ok: it sets its own width, so it runs in the 390 project only (the brief asked for one run per width)
    test.skip(testInfo.project.name !== "w390", "one phone run is enough: the test sets its own width");
    await page.setViewportSize({ width, height: 900 });
    type Podium = { picture: { podium: { team: string; grid: number }[] } };
    await openChangedBriefing<Podium>(page, "after-race-qatar", "2026-11-29T20:00:00Z", (b) => ({
      ...b,
      picture: {
        ...b.picture,
        podium: b.picture.podium.map((p, i) => (i === 0 ? { ...p, team: "Cadillac F1 Team", grid: 0 } : p)),
      },
    }));
    const first = hero(page).getByRole("list", { name: "Podium" }).getByRole("listitem").first();
    const from = first.getByText("· from the pit lane");
    await expect(from).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const start = await from.boundingBox();
    const line = await from.locator("xpath=..").boundingBox();
    const time = await first.locator("span.font-num").last().boundingBox();
    if (!start || !line || !time) throw new Error("the podium row isn't on screen");
    // Dec 2, at 360px: the start text ended at 236.2 and the time began at 234.4. It now fits inside its own column
    // (only the team name gives way; half a pixel for rounding), so it ends before the race time begins
    expect(start.x + start.width).toBeLessThanOrEqual(line.x + line.width + 0.5);
    expect(start.x + start.width).toBeLessThanOrEqual(time.x);
  });
}

// ── Photos and a failed load ─────────────────────────────────────────────────

/** The after-race example's fields the changed copies below touch. */
interface AfterRace {
  validUntil: string | null;
  picture: { podium: { headshotUrl: string | null }[] };
}

// A 1×1 PNG: a photo link that loads
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test("a face whose photo failed tries the newer link a later briefing brings", async ({ page }) => {
  const at = "2026-11-29T20:00:00Z";
  const saved = await savedBriefing<AfterRace>("after-race-qatar");
  // The winner's photo link, and when the page may ask again
  const withPhoto = (headshotUrl: string, validUntil: string): AfterRace => ({
    ...saved,
    validUntil,
    picture: { ...saved.picture, podium: saved.picture.podium.map((p, i) => (i === 0 ? { ...p, headshotUrl } : p)) },
  });
  // Every other host is blocked (beforeEach), so the first link fails; the newer one is served here
  const failing = "https://media.formula1.com/drivers/antonelli-old.png";
  const newer = "https://media.formula1.com/drivers/antonelli-new.png";
  await page.route(newer, (route) => route.fulfill({ contentType: "image/png", body: PHOTO }));
  const asks = await openPausedAt(
    page,
    at,
    withPhoto(failing, "2026-11-29T20:00:30Z"),
    () => withPhoto(newer, "2026-12-02T16:00:00Z"),
    "after-race-qatar",
  );
  const winner = hero(page).getByRole("list", { name: "Podium" }).getByRole("listitem").first();
  const face = winner.locator('[data-face="ANT"]');
  const code = face.getByText("ANT", { exact: true });

  await stepUntil(page, winner, 1);
  // The photo loads lazily: bring it on screen
  await winner.scrollIntoViewIfNeeded();
  await stepUntil(page, code, 1);
  await expect(face.locator("img")).toHaveCount(0);

  // A later briefing brings a newer link, and the tile tries it
  await pauseAfter(page, at, 61);
  await expect.poll(asks).toBe(2);
  await stepUntil(page, face.locator(`img[src="${newer}"]`), 1);
  await expect.poll(() => face.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await expect(code).toHaveCount(0);
});

// Live race week on Dec 2 showed photos for ANT and VER alone, the two the lines name; Russell (P3) had his code.
// Before 2027's first result the table is 2026's final one, and Verstappen (P2) is in no line.
for (const { example, at, code } of [
  { example: "race-week-abu-dhabi", at: "2026-12-02T16:00:00Z", code: "RUS" },
  { example: "race-week-australia-2027", at: "2027-02-22T04:00:00Z", code: "VER" },
]) {
  test(`the drivers' table shows the photo of a driver no line names (${example})`, async ({ page }) => {
    type WithFaces = { faces: { code: string; headshotUrl: string | null }[] };
    const photo = `https://media.formula1.com/drivers/${code.toLowerCase()}.png`;
    await page.route(photo, (route) => route.fulfill({ contentType: "image/png", body: PHOTO }));
    await openChangedBriefing<WithFaces>(page, example, at, (b) => ({
      ...b,
      faces: b.faces.map((f) => (f.code === code ? { ...f, headshotUrl: photo } : f)),
    }));

    const face = drivers(page).locator(`[data-face="${code}"]`);
    await expect(face.locator(`img[src="${photo}"]`)).toHaveCount(1);
    // The table's faces show from 640px (a phone row has no room); there the photo loads
    if ((page.viewportSize()?.width ?? 1440) >= 640) {
      await face.scrollIntoViewIfNeeded();
      await expect.poll(() => face.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
    }
  });
}

test("the drivers' table still shows the lines' faces from an API that sends no faces list", async ({ page }) => {
  // The page may deploy before the API: an older briefing has the lines' faces alone
  type WithFaces = { faces?: unknown; lines: { drivers: { code: string; headshotUrl: string | null }[] }[] };
  const antonelli = "https://media.formula1.com/drivers/antonelli.png";
  await page.route(antonelli, (route) => route.fulfill({ contentType: "image/png", body: PHOTO }));
  await openChangedBriefing<WithFaces>(page, "race-week-abu-dhabi", "2026-12-02T16:00:00Z", (b) => {
    const older = { ...b };
    delete older.faces;
    return {
      ...older,
      lines: b.lines.map((l) => ({
        ...l,
        drivers: l.drivers.map((d) => (d.code === "ANT" ? { ...d, headshotUrl: antonelli } : d)),
      })),
    };
  });

  await expect(drivers(page).locator(`[data-face="ANT"] img[src="${antonelli}"]`)).toHaveCount(1);
  await expect(drivers(page).locator('[data-face="RUS"]').getByText("RUS", { exact: true })).toHaveCount(1);
});

test("the hero photo falls back to F1's plain link when its bigger sizes fail", async ({ page }) => {
  const plain = "https://media.formula1.com/drivers/antonelli.png.transform/2col/image.png";
  // Only the plain 2col link loads: the bigger sizes in the srcset go to a blocked host (beforeEach)
  await page.route(plain, (route) => route.fulfill({ contentType: "image/png", body: PHOTO }));
  await openChangedBriefing<AfterRace>(page, "after-race-qatar", "2026-11-29T20:00:00Z", (b) => ({
    ...b,
    picture: {
      ...b.picture,
      podium: b.picture.podium.map((p, i) => (i === 0 ? { ...p, headshotUrl: plain.replace("/2col/", "/1col/") } : p)),
    },
  }));
  // Both slabs hold the photo (the hidden one loads too); each drops its srcset and shows the plain link.
  // The slabs are the hero's own children; the podium's face tiles sit inside its words
  const photos = hero(page).locator(':scope > [aria-hidden="true"] img');
  await expect(photos).toHaveCount(2);
  for (const photo of await photos.all()) {
    await expect(photo).not.toHaveAttribute("srcset");
    await expect(photo).toHaveAttribute("src", plain);
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  }
});

// The page makes one briefing request, so a failed one leaves nothing to show but the retry notice.
test("a briefing that doesn't arrive says so, keeps its notice through a failed retry, then loads", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("net::ERR_FAILED")) errors.push(msg.text());
  });
  const briefing = /\/api\/v1\/briefing(\?.*)?$/;
  await routeData(page, "race-week-qatar");
  await page.route(briefing, (route) => route.abort("failed"));
  await page.clock.setFixedTime(new Date("2026-11-25T19:00:00Z"));
  await page.goto("/");

  const notice = page.getByTestId("data-link-down");
  await expect(notice).toContainText("DATA LINK LOST");
  // The retry button meets the 44px target (DESIGN.md, Accessibility)
  expect((await notice.getByRole("button", { name: "RETRY NOW" }).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  // A retry that fails again keeps the same notice up: a remount would restart its auto-retries from zero, so
  // they'd never stop, and the loader would flash in between
  await notice.evaluate((el) => el.setAttribute("data-first", "yes"));
  const failedAgain = page.waitForEvent("requestfailed", (req) => briefing.test(req.url()));
  await notice.getByRole("button", { name: "RETRY NOW" }).click();
  await failedAgain;
  await expect(page.getByRole("button", { name: "RETRY NOW" })).toBeEnabled();
  await expect(page.locator('[data-testid="data-link-down"][data-first="yes"]')).toHaveCount(1);
  await expect(page.getByText("LOADING THE BRIEFING")).toHaveCount(0);

  // The next retry gets through, with the saved Qatar race-week example
  await page.unroute(briefing);
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", "race-week-qatar.json") }),
  );
  await notice.getByRole("button", { name: "RETRY NOW" }).click();
  await expect(page.getByTestId("data-link-down")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("QATAR GRAND PRIX");
  expect(errors).toEqual([]);
});

// ── Motion: the title fight's draw-in, the one motion the homepage keeps (his answer, Dec 2) ──

/**
 * How far right each of the title fight's lines shows, in px from the chart's left. A solid line draws with
 * DrawSVG, so its stroke shows from -dashoffset for the dash's length. The dashed line keeps its own dash
 * pattern, so only a clip-path inset can hide its right part.
 */
function lineEnds(chart: Locator) {
  return chart.evaluate((svg) => {
    const solid = [...svg.querySelectorAll<SVGPathElement>("path.chart-line")].map((line) => {
      const style = getComputedStyle(line);
      const total = line.getTotalLength();
      const from = -parseFloat(style.strokeDashoffset) || 0;
      const shown = style.strokeDasharray === "none" ? total : parseFloat(style.strokeDasharray);
      return { x: line.getPointAtLength(Math.min(total, from + shown)).x, opacity: style.opacity };
    });
    const dashed = svg.querySelector<SVGPathElement>("path.chart-line-dash");
    if (!dashed) throw new Error("the title fight has no dashed line");
    const style = getComputedStyle(dashed);
    const box = dashed.getBBox();
    // inset(top right bottom left), shortened when sides match: the right side is the second value, or the only one
    const sides = /^inset\(([^)]*)\)/.exec(style.clipPath)?.[1].trim().split(/\s+/) ?? ["0px"];
    const right = sides[1] ?? sides[0];
    const hidden = right.endsWith("%") ? (parseFloat(right) / 100) * box.width : parseFloat(right);
    return {
      solid,
      dashed: { x: box.x + box.width - hidden, end: box.x + box.width, opacity: style.opacity },
      width: svg.getBoundingClientRect().width,
    };
  });
}

/**
 * Open the off-season briefing with the clock paused before the briefing arrives, so its motion runs only as far
 * as the test moves the clock (page.clock.runFor). A later ask gets `laterAnswer` when given.
 */
async function openOffSeasonPaused(page: Page, laterAnswer?: OffSeason) {
  const file = path.join(API(), "briefing", "off-season-2026.json");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asks = 0;
  await page.route("**/api/v1/briefing**", async (route) => {
    asks += 1;
    await held;
    await (asks > 1 && laterAnswer ? route.fulfill({ json: laterAnswer }) : route.fulfill({ path: file }));
  });
  await page.clock.install({ time: new Date("2026-12-09T13:00:00Z") });
  // Only until the page starts, as in openPausedAt: the API client gives up on a held answer after 5 real seconds
  await page.goto("/", { waitUntil: "commit" });
  await page.clock.pauseAt(new Date("2026-12-09T13:01:00Z"));
  release();
}

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  const chartOf = (page: Page) => titleFight(page).locator('svg[aria-label="Championship points progression"]');

  // DESIGN.md, Motion: the off-season title fight's lines draw in over 2.4 s. The teammate's dashed line used to
  // fade in at full length, so for about a second it reached further than the champion's.
  test("the title fight's dashed line draws in left to right with the solid ones", async ({ page }) => {
    await openOffSeasonPaused(page);
    const chart = chartOf(page);
    await stepUntil(page, chart.locator("path.chart-line-dash"), 1);

    await page.clock.runFor(300);
    const mid = await lineEnds(chart);
    const ends = mid.solid.map((line) => line.x);
    const slack = 0.05 * mid.width;
    // Still drawing: no solid line is near the end yet
    expect(Math.max(...ends)).toBeLessThan(mid.dashed.end - 2 * slack);
    // The dashed line shows as far as the solid ones have drawn, not to its end, and at their strength
    expect(mid.dashed.x).toBeLessThanOrEqual(Math.max(...ends) + slack);
    expect(mid.dashed.x).toBeGreaterThanOrEqual(Math.min(...ends) - slack);
    expect(mid.dashed.opacity).toBe(mid.solid[0].opacity);

    // Once drawn, all of it shows
    await page.clock.runFor(2500);
    const done = await lineEnds(chart);
    expect(done.dashed.x).toBeCloseTo(done.dashed.end, 0);
  });

  // The page re-renders while it asks again in the background (hourly, on return to the tab, on reconnecting). An
  // answer with the same title fight leaves its lines drawn: a fresh copy of the drivers on each render restarted
  // the 2.4 s draw. The later answer is made at a later moment, as production's are, so only its picture is the same.
  test("a background ask with the same title fight doesn't draw its lines in again", async ({ page }) => {
    const example = await savedBriefing<OffSeason>("off-season-2026");
    await openOffSeasonPaused(page, { ...example, generatedAt: "2026-12-09T14:02:00Z" });
    const chart = chartOf(page);
    await stepUntil(page, chart.locator("path.chart-line-dash"), 1);
    await page.clock.runFor(2600);
    const drawn = await lineEnds(chart);
    expect(drawn.dashed.x).toBeCloseTo(drawn.dashed.end, 0);

    // The hourly ask, then frames enough for its answer to land and the page to re-render
    const asked = page.waitForResponse(/\/api\/v1\/briefing/);
    await page.clock.fastForward("01:00:30");
    await asked;
    for (let i = 0; i < 30; i++) await page.clock.runFor(16);
    expect(await lineEnds(chart)).toEqual(drawn);
  });

  // A change of width (a window resized, a phone turned, a scrollbar coming or going) redraws the lines at the new
  // size, but doesn't play their 2.4 s draw again. Widening is the hard case: a line drawn to its old length would
  // stop short of the end. Turning the window crosses a layout (the panels go beside TEAM RADIO or under it), and
  // the chart keeps its lines drawn through that too.
  test("a change of width doesn't draw the title fight's lines in again", async ({ page }) => {
    await openOffSeasonPaused(page);
    const chart = chartOf(page);
    await stepUntil(page, chart.locator("path.chart-line-dash"), 1);
    await page.clock.runFor(2600);
    const size = page.viewportSize() ?? { width: 1440, height: 900 };
    // Narrower first, then back to its width (the page stops growing at 1440, so wider than that changes nothing),
    // then turned
    for (const next of [
      { width: size.width - 100, height: size.height },
      { width: size.width, height: size.height },
      { width: size.height, height: size.width + 30 },
    ]) {
      const before = await chart.getAttribute("viewBox");
      await page.setViewportSize(next);
      await expect.poll(() => chart.getAttribute("viewBox")).not.toBe(before);
      for (let i = 0; i < 10; i++) await page.clock.runFor(16);
      const after = await lineEnds(chart);
      expect(after.dashed.x, `${next.width} wide`).toBeCloseTo(after.dashed.end, 0);
      for (const line of after.solid) expect(line.x, `${next.width} wide`).toBeCloseTo(after.dashed.end, 0);
    }
  });

  // The engineer's lines show at once (his answer, Dec 2: the typing is dropped): every call is whole on the first
  // frame the briefing paints.
  test("the engineer's calls show whole from the first frame, with no typing", async ({ page }) => {
    await openOffSeasonPaused(page);
    const calls = radio(page).locator("[data-call]");
    await stepUntil(page, calls, 2);
    expect(await calls.allTextContents()).toEqual([
      "Verstappen is second, 49 ahead of Russell.",
      "Mercedes won the teams' title: 737 points.",
    ]);
    const hidden = await calls.evaluateAll((els) =>
      els.filter((el) => getComputedStyle(el).visibility !== "visible" || getComputedStyle(el).clipPath !== "none").length,
    );
    expect(hidden).toBe(0);
  });
});
