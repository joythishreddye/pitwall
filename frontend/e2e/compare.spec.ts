import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { GEARED, lean, roomOf } from "../lib/compare/room";
import type { SeasonTable } from "../lib/schemas/season-table";

// The Compare page: two drivers of a season as weights on a balance, everybody else on a rail under it, and a dial between
// the two that runs their season back. A mouse, a finger or the keys do all of it; the address holds the season and the two.
// This suite runs with "reduce motion" on, so the scales are at rest at once; one block turns motion on for how they build.
// The saved 2026 season is from before its last two races, as seasons-2026-races.json is; every other one is whole.

let errors: string[] = [];
let failedOnPurpose: RegExp | null = null;
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  failedOnPurpose = null;
  page.on("console", (msg) => {
    if (msg.type() !== "error" || failedOnPurpose?.test(msg.location().url)) return;
    errors.push(msg.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const headline = (page: Page) => page.getByRole("heading", { level: 1 });
const stage = (page: Page) => page.locator('[role="group"]:has(canvas)');
/** One of the two on the scales, and his points after the races on his weight */
const side = (page: Page, which: 0 | 1) => page.locator(`[data-side="${which}"]`);
const points = (page: Page, which: 0 | 1) => side(page, which).locator("span").nth(1);
const dial = (page: Page) => page.getByRole("slider", { name: "The season, race by race" });
const rail = (page: Page) => page.getByRole("list", { name: /^Every driver, in championship order/ });
/** A driver on the rail by his place in it, the first 0 */
const driver = (page: Page, i: number) => page.locator(`a[data-i="${i}"]`);
/** The words about what the hand is on */
const words = (page: Page) => page.locator("main [aria-live]");
/** Long enough for the scales to have said what they show now */
const twoFrames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const year = (page: Page, season: number) => page.getByRole("navigation", { name: "Seasons" }).getByRole("link", { name: String(season), exact: true });
const width = (page: Page) => page.viewportSize()?.width ?? 0;
const api = (file: string) => path.join(test.info().project.testDir, "fixtures/api", file);
const saved = async (file: string) => JSON.parse(await readFile(api(file), "utf8")) as SeasonTable;

/** Where they are on 2026's rail */
const [VERSTAPPEN, HAMILTON, LECLERC, LAST] = [1, 4, 5, 24];
/** Between Las Vegas and Qatar, and before the season */
const PART_WAY = new Date("2026-11-25T18:00:00Z");
const WINTER = new Date("2026-01-20T18:00:00Z");
const nobody = (season: number) => ({ season, rounds: [], drivers: [], teams: [] });

/** 2026 with all its races run */
async function whole(page: Page, address = "/compare") {
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ path: api("seasons-2026-races-final.json") }));
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ path: api("standings-2026-table-final.json") }));
  await page.goto(address);
  await expect(dial(page)).toBeVisible();
  // The rail's names are set by how wide they are, which a font still on its way can change
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function boxOf(it: Locator) {
  const box = await it.boundingBox();
  if (!box) throw new Error("it has no place on the page");
  return box;
}
async function middleOf(it: Locator) {
  const { x, y, width, height } = await boxOf(it);
  return { x: x + width / 2, y: y + height / 2 };
}

/** The scales as the page lays them out now, in the window's own px. */
async function laidOut(page: Page) {
  const box = await boxOf(stage(page));
  return { box, room: roomOf(box.width, box.height, { drivers: 25, races: 23, most: 33 }) };
}

/** The middle of a race's arc on the dial, counted from 1; 0 is before the first. */
async function arc(page: Page, race: number) {
  const { box, room } = await laidOut(page);
  return { x: box.x + room.middle, y: box.y + room.dial.y + room.dial.first + race * room.dial.step };
}

/** A place on the scales with nothing under the hand: over the rail, below the dial. */
async function bareOf(page: Page) {
  const { box, room } = await laidOut(page);
  return { x: box.x + room.middle, y: box.y + room.rail - 14 };
}

/** Where a weight hangs, half-way down it, with the left one this many points ahead. */
async function weight(page: Page, which: 0 | 1, lead: number) {
  const { box, room } = await laidOut(page);
  const [way, tilt] = [which ? 1 : -1, lean(lead) / GEARED];
  return {
    x: box.x + room.middle + way * room.arm * Math.cos(tilt),
    y: box.y + room.pivot - way * room.arm * Math.sin(tilt) + room.cord + room.weight.height / 2,
  };
}

/** A finger down in one place, along a line, and up in another. */
async function slide(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const finger = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number }[]) => finger.send("Input.dispatchTouchEvent", { type, touchPoints });
  await send("touchStart", [from]);
  for (let k = 1; k <= 10; k++) await send("touchMove", [{ x: from.x + ((to.x - from.x) * k) / 10, y: from.y + ((to.y - from.y) * k) / 10 }]);
  await send("touchEnd", []);
}

test("the scales open on the season's first two", async ({ page }) => {
  await whole(page);
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await expect(page.getByText("Antonelli was ahead of Verstappen after every race.")).toBeVisible();
  await expect(side(page, 0)).toContainText("Antonelli");
  await expect(points(page, 0)).toHaveText("442");
  await expect(side(page, 1)).toContainText("Verstappen");
  await expect(points(page, 1)).toHaveText("341");
  await expect(rail(page).getByRole("listitem")).toHaveCount(25);
  await expect(driver(page, HAMILTON)).toHaveAccessibleName("Lewis Hamilton, 5th, 283 points");
  for (const [i, up] of [[0, true], [VERSTAPPEN, true], [HAMILTON, false]] as const) {
    if (up) await expect(driver(page, i)).toHaveAttribute("aria-current", "true");
    else await expect(driver(page, i)).not.toHaveAttribute("aria-current");
  }
  await expect(year(page, 2026)).toHaveAttribute("aria-current", "page");
  // What the drawing shows, in words
  await expect(stage(page)).toHaveAccessibleName("The 2026 championship as a balance");
  await expect(stage(page)).toContainText("Andrea Kimi Antonelli on the left, with 442 points, and Max Verstappen on the right, with 341 points.");
  await expect(page).toHaveTitle("Antonelli and Verstappen, 2026 · PitWall");
  // Opening it asks for nobody, so the address names nobody
  await expect(page).toHaveURL(/\/compare$/);
});

test("every season opens on its own first two, with the official points", async ({ page }) => {
  for (const season of [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]) {
    const { drivers } = await saved(`standings-${season}-table.json`);
    await page.goto(`/compare?season=${season}`);
    await expect(rail(page).getByRole("listitem")).toHaveCount(drivers.length);
    for (const which of [0, 1] as const) {
      await expect(side(page, which)).toContainText(drivers[which].surname);
      await expect(points(page, which)).toHaveText(String(drivers[which].points));
    }
    await expect(headline(page)).toHaveText(`${drivers[0].surname} ${season === 2026 ? "leads" : "beat"} ${drivers[1].surname} by ${drivers[0].points - drivers[1].points}.`);
  }
});

test("an address with two drivers opens on them, the first on the left", async ({ page }) => {
  await page.goto("/compare?season=2021&drivers=leclerc,norris");
  await expect(headline(page)).toHaveText("Norris beat Leclerc by 1.");
  await expect(side(page, 0)).toContainText("Leclerc");
  await expect(points(page, 0)).toHaveText("159");
  await expect(side(page, 1)).toContainText("Norris");
  await expect(points(page, 1)).toHaveText("160");
  await expect(page).toHaveTitle("Leclerc and Norris, 2021 · PitWall");
  await expect(page).toHaveURL(/\/compare\?season=2021&drivers=leclerc,norris$/);
  // Two who are level
  await whole(page, "/compare?season=2026&drivers=ocon,alonso");
  await expect(headline(page)).toHaveText("Ocon and Alonso finished level.");
  await expect(page.getByText("They finished level, with 7 points each.")).toBeVisible();
});

test("an address whose two aren't both in the season opens on its first two, and names nobody", async ({ page }) => {
  // One who wasn't there that year, one who never was, one name, and one twice
  for (const asked of ["antonelli,norris", "norris,nobody", "norris", "norris,norris"]) {
    await page.goto(`/compare?season=2021&drivers=${asked}`);
    await expect(headline(page), asked).toHaveText("Verstappen beat Hamilton by 8.");
    await expect(page, asked).toHaveURL(/\/compare\?season=2021$/);
  }
});

test("two picks on the rail put two on the scales, and the address goes with them", async ({ page }) => {
  await whole(page);
  const pages = await page.evaluate(() => history.length);
  await driver(page, HAMILTON).click();
  await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 58.");
  await expect(side(page, 0)).toContainText("Hamilton");
  await expect(side(page, 1)).toContainText("Verstappen");
  await expect(words(page)).toContainText("5th · Ferrari");
  await expect(words(page)).toContainText("283 points, 1 win, 159 behind Antonelli.");
  await expect(page.getByText(width(page) > 1180 ? "to put against Hamilton." : "Tap one more, to put against Hamilton").filter({ visible: true })).toBeVisible();
  await expect(page).toHaveURL(/\?season=2026&drivers=hamilton,max_verstappen$/);

  await driver(page, LECLERC).click();
  await expect(headline(page)).toHaveText("Hamilton beat Leclerc by 21.");
  await expect(page.getByText("Hamilton was ahead for good after the Monaco Grand Prix, race 6. Leclerc had been ahead after 5 races.")).toBeVisible();
  await expect(points(page, 0)).toHaveText("283");
  await expect(points(page, 1)).toHaveText("262");
  await expect(page.getByText(/Pick two drivers|Tap two drivers/).filter({ visible: true })).toBeVisible();
  await expect(page).toHaveURL(/\?season=2026&drivers=hamilton,leclerc$/);
  await expect(page).toHaveTitle("Hamilton and Leclerc, 2026 · PitWall");
  // A pick isn't a page of its own to go back through
  expect(await page.evaluate(() => history.length)).toBe(pages);

  // His name in the words leads to his page
  await expect(words(page).getByRole("link", { name: "Charles Leclerc" })).toHaveAttribute("href", "/drivers/leclerc");
  // The address opens on the same two
  await page.reload();
  await expect(headline(page)).toHaveText("Hamilton beat Leclerc by 21.");
});

/** The hint that names who the next one is put against, or nobody */
const against = (page: Page, who: string | null) =>
  who
    ? expect(page.getByText(width(page) > 1180 ? `to put against ${who}.` : `Tap one more, to put against ${who}`).filter({ visible: true })).toBeVisible()
    : expect(page.getByText(/Pick two drivers|Tap two drivers/).filter({ visible: true })).toBeVisible();

test("a driver who's on the scales already is a pick too: the next one is put against him", async ({ page }) => {
  await whole(page);
  await driver(page, 0).click();
  await against(page, "Antonelli");
  await driver(page, HAMILTON).click();
  await expect(headline(page)).toHaveText("Antonelli beat Hamilton by 159.");
  await expect(page).toHaveURL(/drivers=antonelli,hamilton$/);
  await against(page, null);
  // The other of the two keeps his place as well
  await driver(page, HAMILTON).click();
  await driver(page, LECLERC).click();
  await expect(page).toHaveURL(/drivers=leclerc,hamilton$/);
});

test("half a pick goes with the pair it was made on", async ({ page }) => {
  await whole(page);
  await words(page).getByRole("link", { name: "Norris and Hamilton" }).click();
  await expect(page).toHaveURL(/drivers=norris,hamilton$/);
  await driver(page, LECLERC).click();
  await against(page, "Leclerc");
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await against(page, null);
  await driver(page, HAMILTON).click();
  await expect(page).toHaveURL(/drivers=hamilton,max_verstappen$/);
  // A press on his own side is for somebody to take it
  await side(page, 0).click();
  await against(page, null);
  await driver(page, LECLERC).click();
  await expect(page).toHaveURL(/drivers=leclerc,max_verstappen$/);
});

test("a side that's pressed is the one the next driver takes", async ({ page }) => {
  await whole(page);
  await side(page, 1).click();
  await expect(side(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(side(page, 0)).toHaveAttribute("aria-pressed", "false");
  await expect(words(page)).toContainText("Max Verstappen");
  await driver(page, HAMILTON).click();
  await expect(headline(page)).toHaveText("Antonelli beat Hamilton by 159.");
  await expect(side(page, 0)).toContainText("Antonelli");
  await expect(side(page, 1)).toContainText("Hamilton");
  await expect(side(page, 1)).toHaveAttribute("aria-pressed", "false");
  await expect(page).toHaveURL(/drivers=antonelli,hamilton$/);
});

test("a season pressed twice is one step for the browser's back", async ({ page }) => {
  await whole(page);
  await year(page, 2021).dblclick();
  await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 8.");
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
});

test("another season keeps the two if both raced in it, and the browser's back brings the last one", async ({ page }) => {
  await whole(page, "/compare?season=2026&drivers=norris,leclerc");
  await expect(headline(page)).toHaveText("Norris beat Leclerc by 22.");
  await expect(year(page, 2021)).toHaveAttribute("href", "/compare?season=2021&drivers=norris,leclerc");
  await year(page, 2021).click();
  await expect(headline(page)).toHaveText("Norris beat Leclerc by 1.");
  await expect(page).toHaveURL(/\?season=2021&drivers=norris,leclerc$/);
  await expect(year(page, 2021)).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(headline(page)).toHaveText("Norris beat Leclerc by 22.");
  await expect(page).toHaveURL(/\?season=2026&drivers=norris,leclerc$/);
  // Norris wasn't in 2018
  await year(page, 2018).click();
  await expect(headline(page)).toHaveText("Hamilton beat Vettel by 88.");
  await expect(page).toHaveURL(/\/compare\?season=2018$/);
  await page.goBack();
  await expect(headline(page)).toHaveText("Norris beat Leclerc by 22.");
});

test("one season after another as long as the last is weighed whole too", async ({ page }) => {
  // Both have 22 races, the same two are first, and the page isn't loaded afresh
  await page.goto("/compare?season=2021");
  await expect(points(page, 0)).toHaveText("395.5");
  await year(page, 2023).click();
  await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 341.");
  await expect(points(page, 0)).toHaveText("575");
  await expect(page).toHaveTitle("Verstappen and Hamilton, 2023 · PitWall");
});

/** 2026 part-way through, shown at once while it's asked for again; what it returns lets the answer in. */
async function newsComing(page: Page, table: { path: string } | { json: SeasonTable }) {
  await page.clock.install({ time: PART_WAY });
  await page.goto("/compare");
  await expect(headline(page)).toHaveText("Antonelli leads Verstappen by 98.");
  await year(page, 2021).click();
  await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 8.");
  // Two minutes on, what's known of 2026 is old: it shows at once and is asked for again
  await page.clock.fastForward("02:00");
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  for (const [asked, reply] of [["seasons/2026/races", { path: api("seasons-2026-races-final.json") }], ["standings/2026/table", table]] as const) {
    await page.route(`**/api/v1/${asked}`, async (route) => {
      await held;
      await route.fulfill(reply);
    });
  }
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli leads Verstappen by 98.");
  return answer;
}

test("a hand on the dial keeps it when new results come in", async ({ page }) => {
  const answer = await newsComing(page, { path: api("standings-2026-table-final.json") });
  const britain = await arc(page, 9);
  await page.mouse.move(britain.x, britain.y);
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
  answer();
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await expect(dial(page)).toHaveAttribute("aria-valuemax", "23");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
  await expect(points(page, 0)).toHaveText("179");
  await expect(side(page, 0)).toHaveAccessibleName(/^Andrea Kimi Antonelli, on the left, 179 points\./);
  await expect(page.getByText(/^A balance with a weight for each of two drivers: Andrea Kimi Antonelli on the left, with 179 points/)).toBeAttached();
  await page.mouse.move(2, 2);
  await expect(points(page, 0)).toHaveText("442");
});

test("a season read again with a race fewer takes the keys back to its last one", async ({ page }) => {
  const table = await saved("standings-2026-table.json");
  const rounds = table.rounds.slice(0, -2);
  const short = <T,>(each: T[]) => each.slice(0, rounds.length);
  const drivers = table.drivers
    .map((d) => ({ ...d, after: short(d.after), places: short(d.places), results: short(d.results) }))
    .map((d) => ({ ...d, points: d.after.at(-1) ?? 0, position: d.places.at(-1) ?? 99 }))
    .sort((a, b) => a.position - b.position);
  const teams = table.teams.map((t) => ({ ...t, after: short(t.after), points: t.after[rounds.length - 1] ?? 0 }));
  const answer = await newsComing(page, { json: { ...table, rounds, drivers, teams } });
  await dial(page).focus();
  await page.keyboard.press("End");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "21");
  answer();
  await expect(dial(page)).toHaveAttribute("aria-valuemax", "19");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "19");
  // The next press goes on from there
  await page.keyboard.press("ArrowUp");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "18");
});

test("half a pick outlives new results, even when somebody else is second now", async ({ page }) => {
  const table = await saved("standings-2026-table-final.json");
  const [, verstappen, russell] = table.drivers;
  Object.assign(russell, { position: 2, points: 345, after: [...russell.after.slice(0, -1), 345], places: [...russell.places.slice(0, -1), 2] });
  Object.assign(verstappen, { position: 3, places: [...verstappen.places.slice(0, -1), 3] });
  table.drivers.splice(1, 2, russell, verstappen);
  const answer = await newsComing(page, { json: table });
  await driver(page, 0).click();
  await against(page, "Antonelli");
  await expect(page).toHaveURL(/\/compare$/);
  answer();
  await expect(driver(page, 1)).toHaveAccessibleName("George Russell, 2nd, 345 points");
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await expect(words(page)).toContainText("Andrea Kimi Antonelli");
  await against(page, "Antonelli");
  await driver(page, HAMILTON).click();
  await expect(page).toHaveURL(/drivers=antonelli,hamilton$/);
});

test("a mouse on the dial runs the season, and leaving it brings the end back", async ({ page }) => {
  await whole(page);
  const britain = await arc(page, 9);
  await page.mouse.move(britain.x, britain.y);
  await expect(words(page)).toContainText("Round 9 of 23 · Britain · Jul 5");
  await expect(words(page)).toContainText("Antonelli by 103");
  await expect(words(page)).toContainText("Antonelli 179, Verstappen 76 so far.");
  await expect(points(page, 0)).toHaveText("179");
  await expect(points(page, 1)).toHaveText("76");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
  // What the page says of the whole season stands
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await page.mouse.move(2, 2);
  await expect(points(page, 0)).toHaveText("442");
  await expect(words(page)).toContainText("A close one");
  // A driver under the mouse is in the words while it's there
  const { x, y } = await middleOf(driver(page, LECLERC));
  await page.mouse.move(x, y);
  await expect(words(page)).toContainText("Charles Leclerc");
  await page.mouse.move(2, 2);
  await expect(words(page)).not.toContainText("Charles Leclerc");
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  // The keys go on from where the mouse has it
  await dial(page).focus();
  await page.keyboard.press("ArrowUp");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "22");
  await page.mouse.move(britain.x, britain.y);
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
  await page.keyboard.press("ArrowDown");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "10");
});

test("a hand between two races is on the nearer one: the beam leans as the points say", async ({ page }) => {
  await whole(page);
  const drawn = () => page.locator("canvas").evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const [on, between] = [await arc(page, 9), await arc(page, 9.35)];
  await page.mouse.move(on.x, on.y);
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
  const nine = await drawn();
  await page.mouse.move(on.x, on.y + 40);
  await expect.poll(drawn).not.toBe(nine);
  await page.mouse.move(between.x, between.y);
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
  await expect.poll(drawn).toBe(nine);
});

test("the keys run the season on the dial", async ({ page }) => {
  await whole(page);
  await dial(page).focus();
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "23");
  await expect(dial(page)).toHaveAttribute("aria-valuemax", "23");
  await expect(dial(page)).toHaveAttribute("aria-valuetext", /^Round 23 of 23 /);
  const at = async (key: string, race: number) => {
    await page.keyboard.press(key);
    await expect(dial(page), key).toHaveAttribute("aria-valuenow", String(race));
  };
  // Down the dial is on through the season
  await at("ArrowUp", 22);
  await at("ArrowLeft", 21);
  await at("PageUp", 16);
  await at("PageDown", 21);
  await at("ArrowDown", 22);
  await at("ArrowRight", 23);
  await at("ArrowDown", 23);
  await at("Home", 0);
  await expect(dial(page)).toHaveAttribute("aria-valuetext", "Before the first race. Level. Nobody has a point yet.");
  await expect(points(page, 0)).toHaveText("0");
  await at("ArrowUp", 0);
  await at("PageDown", 5);
  for (const race of [6, 7, 8, 9]) await at("ArrowDown", race);
  await expect(dial(page)).toHaveAttribute("aria-valuetext", "Round 9 of 23 · Britain · Jul 5. Antonelli by 103. Antonelli 179, Verstappen 76 so far.");
  await expect(words(page)).toContainText("Points from the weekend: Antonelli 8, Verstappen 3.");
  await expect(points(page, 1)).toHaveText("76");
  await at("End", 23);
  await at("PageUp", 18);
  // Gone from the dial, the season is whole again
  await page.keyboard.press("Tab");
  await expect(dial(page)).not.toBeFocused();
  await expect(points(page, 0)).toHaveText("442");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "23");
});

test("a mouse that takes hold of a weight has the whole season back, and the keys go on from there", async ({ page }) => {
  await whole(page);
  await dial(page).focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowDown");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
  const lead = Number(await points(page, 0).textContent()) - Number(await points(page, 1).textContent());
  const his = await weight(page, 0, lead);
  await page.mouse.move(his.x, his.y);
  await page.mouse.down();
  await page.mouse.move(his.x + 6, his.y + 8, { steps: 4 });
  await page.mouse.up();
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "23");
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await expect(dial(page)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(dial(page)).toHaveAttribute("aria-valuenow", "22");
});

test("the keys go through the drivers, and Enter or Space puts one on the scales", async ({ page }) => {
  await whole(page);
  // Past the dial and the driver on the right is the rail, one stop for all of it
  await dial(page).focus();
  await page.keyboard.press("Tab");
  await expect(side(page, 1)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(driver(page, 0)).toBeFocused();
  await expect(words(page)).toContainText("Andrea Kimi Antonelli");
  await expect(words(page)).toContainText("Clear in front after 21 of the 23 races.");
  await page.keyboard.press("ArrowRight");
  await expect(driver(page, VERSTAPPEN)).toBeFocused();
  await expect(words(page)).toContainText("Max Verstappen");
  for (let i = VERSTAPPEN; i < HAMILTON; i++) await page.keyboard.press("ArrowRight");
  await expect(driver(page, HAMILTON)).toBeFocused();
  // Nobody moves until he's picked
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await page.keyboard.press("Enter");
  await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 58.");
  await expect(driver(page, HAMILTON)).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "2026: Verstappen beat Hamilton by 58." })).toBeAttached();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(headline(page)).toHaveText("Hamilton beat Leclerc by 21.");
  await expect(page).toHaveURL(/drivers=hamilton,leclerc$/);

  await page.keyboard.press("End");
  await expect(driver(page, LAST)).toBeFocused();
  await expect(words(page)).toContainText("Rafael Camara");
  await expect(words(page)).toContainText("Raced in 4 of the 23. Best finish: 15th, at the Abu Dhabi Grand Prix.");
  await page.keyboard.press("ArrowRight");
  await expect(driver(page, LAST)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(driver(page, 0)).toBeFocused();
  // Down goes to the next row where there are two
  const { room } = await laidOut(page);
  await page.keyboard.press("ArrowDown");
  await expect(driver(page, room.rows > 1 ? room.per : 0)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(driver(page, 0)).toBeFocused();
  // And where there's no row that way, nowhere
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  await expect(driver(page, 1)).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await expect(driver(page, LAST - 1)).toBeFocused();
  await page.keyboard.press("Home");
  // The next Tab leaves the rail for his name, and he's not on the scales: the words stay his while the focus is there
  for (let i = 0; i < LECLERC + 1; i++) await page.keyboard.press("ArrowRight");
  const his = await driver(page, LECLERC + 1).getAttribute("aria-label");
  await page.keyboard.press("Tab");
  const link = words(page).getByRole("link");
  await expect(link).toBeFocused();
  await twoFrames(page);
  await expect(link).toBeFocused();
  expect(his).toContain(((await link.textContent()) ?? "?").trim());
  await page.keyboard.press("Shift+Tab");
  await expect(driver(page, LECLERC + 1)).toBeFocused();
  // Past it they're back to whoever was picked last
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(link).not.toBeFocused();
  await expect(words(page)).toContainText("Charles Leclerc");
});

test("with nobody picked, the keys can go from a driver on the rail to his name and open his page", async ({ page }) => {
  await whole(page);
  await side(page, 1).focus();
  await page.keyboard.press("Tab");
  await expect(words(page)).toContainText("Andrea Kimi Antonelli");
  await page.keyboard.press("Tab");
  await twoFrames(page);
  const name = words(page).getByRole("link", { name: "Andrea Kimi Antonelli" });
  await expect(name).toBeFocused();
  // Escape is back to nobody: the focus is on the rail again, not lost with his name
  await page.keyboard.press("Escape");
  await expect(words(page)).toContainText("A close one");
  await expect(driver(page, 0)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
  // A mouse going by, over nobody, another driver and the dial, then off the scales, doesn't take his name from under the keys
  for (const { x, y } of [await bareOf(page), await middleOf(driver(page, HAMILTON)), await arc(page, 9), { x: 2, y: 2 }]) {
    await page.mouse.move(x, y);
    await twoFrames(page);
    await expect(name).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/drivers\/antonelli$/);
});

test("a mouse left on one driver doesn't come before the keys on another", async ({ page }) => {
  await whole(page);
  await driver(page, HAMILTON).click();
  await expect(words(page)).toContainText("Lewis Hamilton");
  await page.keyboard.press("ArrowRight");
  await expect(words(page)).toContainText("Charles Leclerc");
  await page.keyboard.press("Tab");
  const name = words(page).getByRole("link", { name: "Charles Leclerc" });
  await expect(name).toBeFocused();
  await page.mouse.move(2, 2);
  await twoFrames(page);
  await expect(name).toBeFocused();
  // While the keys are on the rail the words are about whoever the mouse is on, and theirs again once it's off him
  await page.keyboard.press("Shift+Tab");
  await expect(driver(page, LECLERC)).toBeFocused();
  const [him, bare] = [await middleOf(driver(page, VERSTAPPEN)), await bareOf(page)];
  await page.mouse.move(him.x, him.y);
  await expect(words(page)).toContainText("Max Verstappen");
  await page.mouse.move(bare.x, bare.y);
  await expect(words(page)).toContainText("Charles Leclerc");
  // Tab leaves the rail from where the focus is, whoever the words are about
  await page.keyboard.press("Home");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await twoFrames(page);
  await expect(words(page).getByRole("link", { name: "Norris and Hamilton" })).toBeFocused();
});

test("a pair that's offered stays under the keys as a mouse goes by, and a double press is one", async ({ page }) => {
  await whole(page);
  const offer = words(page).getByRole("link", { name: "Norris and Hamilton" });
  // A key first, so the focus shows as the keys' own
  await dial(page).focus();
  await page.keyboard.press("Tab");
  await offer.focus();
  const { x, y } = await middleOf(driver(page, LECLERC));
  await page.mouse.move(x, y);
  await twoFrames(page);
  await expect(offer).toBeFocused();
  const britain = await arc(page, 9);
  await page.mouse.move(britain.x, britain.y);
  await twoFrames(page);
  await expect(offer).toBeFocused();
  // One that goes on moving is a hand, and has its say while it's there
  for (let k = 0; k < 14; k++) {
    await page.mouse.move(x + (k % 2), y);
    await page.waitForTimeout(55);
  }
  await expect(words(page)).toContainText("Charles Leclerc");
  // Off the drivers again, the pair is back and the keys are on it
  await page.mouse.move(2, 2);
  await expect(offer).toBeFocused();
  await offer.dblclick();
  await expect(headline(page)).toHaveText(/^(Norris beat Hamilton|Hamilton beat Norris) by /);
  await expect(page).toHaveURL(/drivers=norris,hamilton$/);
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
});

test("two more pairs are offered, and the browser's back undoes each", async ({ page }) => {
  await whole(page);
  await expect(words(page)).toContainText("A close one");
  await expect(words(page)).toContainText("1 point apart after 23 races.");
  await words(page).getByRole("link", { name: "Norris and Hamilton" }).click();
  await expect(headline(page)).toHaveText("Norris beat Hamilton by 1.");
  await expect(page).toHaveURL(/\?season=2026&drivers=norris,hamilton$/);
  // It's on the scales now, so it's no longer offered
  await expect(words(page).getByRole("link", { name: "Norris and Hamilton" })).toHaveCount(0);
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
  await expect(page).toHaveURL(/\/compare$/);

  await expect(words(page)).toContainText("Or team-mates: Antonelli and Russell.");
  await words(page).getByRole("link", { name: "Antonelli and Russell" }).click();
  await expect(headline(page)).toHaveText("Antonelli beat Russell by 148.");
  await expect(page).toHaveURL(/drivers=antonelli,russell$/);
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true });

  test("two taps pick two, and a tap on the dial goes to that race and stays there", async ({ page }) => {
    await whole(page);
    await driver(page, HAMILTON).tap();
    await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 58.");
    await driver(page, LECLERC).tap();
    await expect(headline(page)).toHaveText("Hamilton beat Leclerc by 21.");
    await expect(words(page)).toContainText("Charles Leclerc");
    const race = await arc(page, 9);
    await page.touchscreen.tap(race.x, race.y);
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
    await expect(points(page, 0)).toHaveText("147");
    await expect(words(page)).toContainText("Round 9 of 23 · Britain · Jul 5");
    // A keyboard goes on from there
    await dial(page).focus();
    await page.keyboard.press("ArrowDown");
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "10");
    await page.touchscreen.tap(race.x, race.y);
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
    // So does it from driver to driver, and the words are about the one it's on
    await side(page, 1).focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("ArrowLeft");
    await expect(words(page)).toContainText("Lando Norris");
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "23");
    await page.touchscreen.tap(race.x, race.y);
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
    // The next tap on a driver has the whole season back
    await driver(page, 0).tap();
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "23");
    await expect(points(page, 0)).toHaveText("442");
  });

  test("a finger sideways runs the season on the dial, and along the rail picks where it lets go", async ({ page }) => {
    await whole(page);
    const { x, y } = await arc(page, 9);
    const now = async () => Number(await dial(page).getAttribute("aria-valuenow"));
    await slide(page, { x, y }, { x: x + 90, y });
    await expect.poll(now).toBeGreaterThan(9);
    const later = await now();
    // From where it was left, not from under the finger
    await slide(page, { x, y }, { x: x - 50, y });
    await expect.poll(now).toBeLessThan(later);
    expect(await now()).toBeGreaterThan(9);

    await slide(page, await middleOf(driver(page, 2)), await middleOf(driver(page, HAMILTON)));
    await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 58.");
    await expect(page).toHaveURL(/drivers=hamilton,max_verstappen$/);
  });

  test("a finger that scrolls the page from the rail or the dial leaves the scales alone", async ({ page }) => {
    await page.setViewportSize({ width: width(page), height: 700 });
    await whole(page);
    await expect(stage(page)).toHaveCSS("touch-action", "pan-y pinch-zoom");
    const finger = await page.context().newCDPSession(page);
    /** To the top again, once the browser has done with the finger's scroll: that goes on for some frames after the finger's gone. */
    const backUp = async () => {
      await expect.poll(() => page.evaluate(async () => {
        const then = window.scrollY;
        for (let k = 0; k < 8; k++) await new Promise(requestAnimationFrame);
        return window.scrollY === then;
      })).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    };
    const from = [await middleOf(driver(page, HAMILTON)), await arc(page, 9)];
    for (const { x, y } of from) {
      await finger.send("Input.synthesizeScrollGesture", { x, y, xDistance: 0, yDistance: -60, gestureSourceType: "touch", speed: 1200 });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20);
      await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
      await expect(dial(page)).toHaveAttribute("aria-valuenow", "23");
      await expect(words(page)).toContainText("A close one");
      await backUp();
    }
    await expect(page).toHaveURL(/\/compare$/);

    // A race the finger left the season on stays too, from the rail and from a bare place, until a tap
    const race = await arc(page, 9);
    await page.touchscreen.tap(race.x, race.y);
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
    const bare = await bareOf(page);
    for (const { x, y } of [from[0], bare]) {
      await finger.send("Input.synthesizeScrollGesture", { x, y, xDistance: 0, yDistance: -60, gestureSourceType: "touch", speed: 1200 });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20);
      await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
      await expect(points(page, 0)).toHaveText("179");
      await backUp();
    }
    // Even one that had begun to go sideways before the browser took it
    for (const { x, y } of [from[0], race]) {
      await finger.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (const dx of [6, 12, 24, 40]) await finger.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y }] });
      await finger.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await expect(dial(page)).toHaveAttribute("aria-valuenow", "9");
      await expect(points(page, 0)).toHaveText("179");
    }
    await page.touchscreen.tap(bare.x, bare.y);
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "23");
  });

  test("a second finger is no part of what the first is doing", async ({ page }) => {
    await whole(page);
    const finger = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number; id: number }[]) => finger.send("Input.dispatchTouchEvent", { type, touchPoints });
    // Two resting on the rail, and the first gives a little: nobody was picked
    const [one, two] = [await middleOf(driver(page, HAMILTON)), await middleOf(driver(page, 9))];
    await send("touchStart", [{ ...one, id: 0 }]);
    await send("touchStart", [{ ...one, id: 0 }, { ...two, id: 1 }]);
    await send("touchMove", [{ x: one.x + 1, y: one.y, id: 0 }, { ...two, id: 1 }]);
    await send("touchEnd", []);
    await twoFrames(page);
    await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
    await expect(page).toHaveURL(/\/compare$/);
    // One runs the season while another comes down on a bare place
    const race = await arc(page, 9);
    const bare = await bareOf(page);
    await send("touchStart", [{ ...race, id: 0 }]);
    for (const dx of [4, 8, 12]) await send("touchMove", [{ x: race.x - dx, y: race.y, id: 0 }]);
    await send("touchStart", [{ x: race.x - 12, y: race.y, id: 0 }, { ...bare, id: 1 }]);
    await send("touchEnd", [{ x: race.x - 12, y: race.y, id: 0 }]);
    await twoFrames(page);
    expect(Number(await dial(page).getAttribute("aria-valuenow"))).toBeLessThan(12);
    await send("touchEnd", []);
    await twoFrames(page);
    expect(Number(await dial(page).getAttribute("aria-valuenow"))).toBeLessThan(12);
  });
});

test("part-way through a season: who leads, the races to go, and none of them on the dial", async ({ page }) => {
  await page.clock.setFixedTime(PART_WAY);
  await page.goto("/compare?season=2026&drivers=norris,hamilton");
  await expect(headline(page)).toHaveText("Hamilton leads Norris by 3.");
  await expect(page.getByText("Hamilton has never been behind Norris on points, and has been ahead since the Canadian Grand Prix, race 5. 2 races to go.")).toBeVisible();
  await expect(dial(page)).toHaveAttribute("aria-valuemax", "21");
  await expect(dial(page)).toHaveAttribute("aria-valuetext", /^Round 21 of 23 · Las Vegas /);
  // Past the last race that's been run there's nowhere to go
  const { x, y } = await arc(page, 23);
  await page.mouse.move(x, y);
  await expect(words(page)).toContainText("Round 21 of 23");
  await expect(words(page)).toContainText("Hamilton by 3");
  await page.mouse.move(2, 2);
  // The closest two are level, and say so
  await expect(words(page)).toContainText("Level after 21 races.");
  await words(page).getByRole("link", { name: "Russell and Norris" }).click();
  await expect(headline(page)).toHaveText("Russell and Norris are level.");
  await expect(page.getByText("They are level, with 264 points each. Better finishes put Russell ahead, 4th to 5th. 2 races to go.")).toBeVisible();
});

test("it says it's loading, but not at once, and the scales and the words stay where they are when the season comes", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/v1/standings/2026/table", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/compare");
  await expect(page.getByText("Loading the season…")).toBeVisible();
  // The scales are there, with nothing on them
  await expect(stage(page)).toBeVisible();
  await expect(dial(page)).toHaveCount(0);
  await expect(rail(page)).toHaveCount(0);
  await expect(page.locator("[data-side]")).toHaveCount(0);
  const before = await boxOf(stage(page));
  const wordsAt = await headline(page).evaluate((el) => el.getBoundingClientRect().top);
  release();
  await expect(headline(page)).toHaveText("Antonelli leads Verstappen by 98.");
  await expect(page.getByText("Loading the season…")).toHaveCount(0);
  const after = await boxOf(stage(page));
  expect([after.x, after.y, after.width]).toEqual([before.x, before.y, before.width]);
  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(4);
  expect(Math.abs((await headline(page).evaluate((el) => el.getBoundingClientRect().top)) - wordsAt)).toBeLessThanOrEqual(4);
});

test("a season that doesn't load says so, and loads on another try", async ({ page }) => {
  failedOnPurpose = /\/api\/v1\/standings\/2026\/table/;
  let down = true;
  await page.route("**/api/v1/standings/2026/table", (route) => (down ? route.fulfill({ status: 503, json: { detail: "busy" } }) : route.continue()));
  await page.goto("/compare?season=2026&drivers=norris,leclerc");
  await expect(headline(page)).toHaveText("Couldn’t load the season.");
  await expect(page.getByRole("status").filter({ hasText: "Couldn’t load the season." })).toBeAttached();
  await expect(page.getByText("The championship data isn’t answering right now.")).toBeVisible();
  await expect(dial(page)).toHaveCount(0);
  // The other seasons are still a press away, with the same two
  await year(page, 2021).click();
  await expect(headline(page)).toHaveText("Norris beat Leclerc by 1.");
  await page.goBack();
  await expect(headline(page)).toHaveText("Couldn’t load the season.");
  const before = await boxOf(stage(page));
  // It fails again, and the keyboard is where it was
  const again = page.getByRole("button", { name: "Try again" });
  await again.focus();
  const failed = page.waitForResponse("**/api/v1/standings/2026/table");
  await page.keyboard.press("Enter");
  await failed;
  await expect(again).toBeFocused();
  down = false;
  await page.keyboard.press("Enter");
  await expect(headline(page)).toHaveText("Norris leads Leclerc by 14.");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page).toHaveURL(/\?season=2026&drivers=norris,leclerc$/);
  const after = await boxOf(stage(page));
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(4);
});

test("next season's year has room of its own once its races are listed", async ({ page }) => {
  await page.route("**/api/v1/seasons", (route) => route.fulfill({ json: [{ year: 2027, race_count: 24 }, { year: 2026, race_count: 23 }] }));
  await page.route("**/api/v1/standings/2027/table", (route) => route.fulfill({ json: nobody(2027) }));
  await page.route("**/api/v1/seasons/2027/races", (route) => route.fulfill({ json: [] }));
  await whole(page);
  await expect(year(page, 2027)).toBeVisible();
  // The widest and the narrowest window of each kind
  for (const size of width(page) >= 1440 ? [1440, 1181] : width(page) >= 768 ? [1180, 1001, 1000, 901, 900, 768, 761] : [760, 390, 360]) {
    await page.setViewportSize({ width: size, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `${size} px` }).toBeLessThanOrEqual(0);
    const [next, left] = [await boxOf(year(page, 2027)), await boxOf(side(page, 0))];
    expect(next.width, `${size} px`).toBeGreaterThanOrEqual(43.9);
    expect(next.y + next.height, `${size} px`).toBeLessThanOrEqual(left.y);
  }
  await year(page, 2027).click();
  await expect(headline(page)).toHaveText("No standings for 2027.");
});

test("a season not begun, and one nobody has, say so and lead to one that's there", async ({ page }) => {
  await page.clock.setFixedTime(WINTER);
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ json: nobody(2026) }));
  await page.goto("/compare");
  await expect(headline(page)).toHaveText("No points yet in 2026.");
  await expect(page.getByText("The first race is in Melbourne, Mar 8.")).toBeVisible();
  await expect(dial(page)).toHaveCount(0);
  await page.getByRole("link", { name: "See the 2025 season" }).click();
  await expect(headline(page)).toHaveText("Norris beat Verstappen by 2.");

  failedOnPurpose = /\/api\/v1\/seasons\/2031\/races/;
  await page.route("**/api/v1/standings/2031/table", (route) => route.fulfill({ json: nobody(2031) }));
  await page.goto("/compare?season=2031");
  await expect(headline(page)).toHaveText("No standings for 2031.");
  await expect(page).toHaveTitle("Compare · PitWall");
  await expect(page.getByRole("link", { name: "See the 2026 season" })).toHaveAttribute("href", "/compare?season=2026");
});

test("every control has room for a finger, no text is under 13 px (12 on a phone), and nothing runs off the screen", async ({ page }) => {
  await whole(page);
  // This window, and the sizes between it and the next one
  const sizes = width(page) >= 1440 ? [1181, 1300, 1301, 1440, 1500, 1501, 1910, 2560] : width(page) >= 768 ? [761, 768, 900, 1000, 1001, 1100, 1180] : [360, 390, 430, 600, 760];
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size <= 760 ? 844 : 900 });
    // Two frames for the page to be laid out again
    await twoFrames(page);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `${size} px scrolls sideways` }).toBeLessThanOrEqual(0);
    await expect.poll(() => headline(page).evaluate((el) => el.scrollWidth - el.clientWidth), { message: `the headline at ${size} px` }).toBeLessThanOrEqual(1);
    // Nobody picked, then one picked: the words have other links in them
    for (const picked of [false, true]) {
      if (picked) await driver(page, HAMILTON).click();
      const { small, tiny } = await page.locator("body").evaluate((body, least) => {
        const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
        const small = [...body.querySelectorAll("main a, main button, footer a")].filter(shown).flatMap((el) => {
          let { width, height } = el.getBoundingClientRect();
          // Some take a press a little way round their words
          const round = getComputedStyle(el, "::after");
          if (round.content !== "none" && round.position === "absolute") {
            const out = (edge: string) => Math.max(0, -parseFloat(edge) || 0);
            width += out(round.left) + out(round.right);
            height += out(round.top) + out(round.bottom);
          }
          // All the drivers of a season hang side by side with no gaps
          const wide = el.matches("[data-i]") ? 24 : 44;
          return width >= wide - 0.1 && height >= 43.9 ? [] : [`${el.textContent} ${width.toFixed(1)}x${height.toFixed(1)}`];
        });
        const tiny = [...body.querySelectorAll("main *, footer, footer *")].filter((el) => shown(el) && !el.closest(".sr-only")).flatMap((el) => {
          const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
          const size = parseFloat(getComputedStyle(el).fontSize);
          return own && size < least ? [`${el.textContent} ${size}`] : [];
        });
        return { small, tiny };
      }, size <= 760 ? 12 : 13);
      expect(small, `${size} px`).toEqual([]);
      expect(tiny, `${size} px`).toEqual([]);
    }
    // The hand leaves, and the words are the offers again
    await page.mouse.move(2, 2);
    await page.keyboard.press("Escape");
    await expect(words(page)).toContainText(/A close one|team-mates/);
  }
});

test("the names, the dial, the rail, the hints and the words keep clear of each other", async ({ page }) => {
  await whole(page, "/compare?season=2026&drivers=max_verstappen,hulkenberg");
  const small = width(page) <= 1180;
  const sizes = small ? (width(page) <= 760 ? [[360, 780], [390, 844], [760, 900]] : [[761, 900], [1000, 900], [1180, 900]]) : [[1181, 650], [1181, 900], [1240, 900], [1300, 900], [1440, 650], [1440, 900], [1501, 700], [1910, 950], [2560, 1300]];
  for (const [wide, tall] of sizes) {
    await page.setViewportSize({ width: wide, height: tall });
    const told = (words: string) => page.locator("main p", { hasText: words }).filter({ visible: true });
    const parts: Record<string, Locator> = {
      left: side(page, 0),
      right: side(page, 1),
      dial: dial(page),
      // On a small screen the two hints are one line under the scales
      ...(small ? { hints: told("Tap two drivers. Swipe the dial to replay it.") } : { "how to pick": told("Pick two drivers"), "how to replay": told("Run down the dial") }),
      discs: told("Each disc is a race"),
      rail: rail(page).locator("li").first().locator("a"),
      headline: headline(page),
      words: words(page),
    };
    const over = async () => {
      const boxes = await Promise.all(Object.entries(parts).map(async ([name, it]) => ({ name, ...(await boxOf(it)) })));
      return boxes.flatMap((a, i) =>
        boxes.slice(i + 1).flatMap((b) => {
          const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          return across > 0.5 && down > 0.5 ? [`${a.name} and ${b.name} by ${across.toFixed(0)}x${down.toFixed(0)}`] : [];
        }),
      );
    };
    // The page is laid out again a moment after its window changes
    await expect.poll(over, { message: `${wide}x${tall}` }).toEqual([]);
    // Nor do two neighbours' names on the rail
    const touching = () =>
      rail(page).locator("a span").evaluateAll((all) => {
        const boxes = all.map((el) => ({ name: el.textContent, ...el.getBoundingClientRect().toJSON() }));
        return boxes.slice(1).flatMap((b, i) => (Math.abs(b.top - boxes[i].top) < 2 && b.left < boxes[i].right ? [`${boxes[i].name} and ${b.name}`] : []));
      });
    // With reduced motion a name has its new letters a frame before its new place
    await expect.poll(touching, { message: `${wide}x${tall}` }).toEqual([]);
  }
});

test("the years and the way to the full standings are clear of the top bar and the drivers, to their edges", async ({ page }) => {
  await whole(page);
  const way = page.getByRole("link", { name: "Full standings" });
  const bar = page.getByRole("banner");
  for (const wide of width(page) <= 760 ? [360, 390, 759, 760] : width(page) <= 1180 ? [761, 768, 1000, 1180] : [1181, 1440]) {
    await page.setViewportSize({ width: wide, height: 900 });
    // Nothing lies over a year, so a press near its edge is still that year's
    await expect
      .poll(
        () =>
          page.getByRole("navigation", { name: "Seasons" }).getByRole("link").evaluateAll((all) =>
            all.flatMap((el) => {
              const { left, right, top, bottom } = el.getBoundingClientRect();
              const corners = [[left + 3, top + 3], [right - 3, top + 3], [left + 3, bottom - 3], [right - 3, bottom - 3]];
              return corners.every(([x, y]) => document.elementFromPoint(x, y)?.closest("a") === el) ? [] : [el.textContent];
            }),
          ),
        { message: `${wide}px` },
      )
      .toEqual([]);
    // At 760px the top bar has its links already and the years still have two rows, so there's no room for it
    await expect(way).toBeVisible({ visible: wide !== 760 });
    if (wide === 760) continue;
    await expect(way).toHaveAttribute("href", "/standings?season=2026");
    const its = await boxOf(way);
    for (const part of [bar.getByRole("link", { name: "PitWall home" }), bar.getByRole("navigation", { name: "Main" }), bar.getByRole("button", { name: "Open menu" }), page.getByRole("navigation", { name: "Seasons" })]) {
      if (!(await part.isVisible())) continue;
      const other = await boxOf(part);
      const across = Math.min(its.x + its.width, other.x + other.width) - Math.max(its.x, other.x);
      const down = Math.min(its.y + its.height, other.y + other.height) - Math.max(its.y, other.y);
      expect(across > 0.5 && down > 0.5, `${wide}px: over ${part}`).toBe(false);
    }
  }
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  /**
   * Nothing on the scales moves, within 15 seconds of the page's own time. They start a frame or two after what set them
   * off. The beam takes seconds to come to rest, so its frames are run one after another instead of waited for: the test
   * puts the page on Playwright's clock before it opens it.
   */
  async function atRest(page: Page) {
    await page.clock.runFor(200);
    const moving = async () => (await stage(page).getAttribute("data-moving")) !== null;
    for (let ms = 0; ms < 15_000 && (await moving()); ms += 250) await page.clock.runFor(250);
    expect(await moving()).toBe(false);
  }

  test("a hand on the dial cuts the building short, and the season runs on from there", async ({ page }) => {
    await whole(page);
    await expect(stage(page)).toHaveAttribute("data-moving");
    const { x, y } = await arc(page, 20);
    await page.mouse.move(x, y);
    await expect(dial(page)).toHaveAttribute("aria-valuenow", "20");
    const then = Number(await points(page, 0).textContent());
    await page.mouse.move(2, 2);
    const least = await points(page, 0).evaluate(async (el) => {
      let least = Infinity;
      for (const end = performance.now() + 500; performance.now() < end; await new Promise(requestAnimationFrame)) least = Math.min(least, Number(el.textContent));
      return least;
    });
    expect(least).toBeGreaterThanOrEqual(then);
    await expect(points(page, 0)).toHaveText("442");
  });

  test("the weights are built once a season, race by race, and come to rest", async ({ page }) => {
    await page.clock.install();
    await whole(page);
    // The words don't wait for it
    await expect(headline(page)).toHaveText("Antonelli beat Verstappen by 101.");
    await expect(stage(page)).toHaveAttribute("data-moving");
    expect(Number(await points(page, 0).textContent())).toBeLessThan(442);
    await expect(points(page, 0)).toHaveText("442", { timeout: 8_000 });
    await atRest(page);
    // Another driver comes up whole
    await driver(page, HAMILTON).click();
    await expect(points(page, 0)).toHaveText("283", { timeout: 500 });
    await page.mouse.move(2, 2);
    await atRest(page);
    await expect(points(page, 0)).toHaveText("283");
    // Another season is built again
    await year(page, 2021).click();
    await page.waitForFunction(() => {
      const [name, points] = document.querySelectorAll('[data-side="0"] span');
      return name?.textContent === "Hamilton" && Number(points?.textContent) < 100;
    });
    await expect(points(page, 0)).toHaveText("387.5", { timeout: 6_000 });
    await expect(points(page, 1)).toHaveText("395.5");
    await atRest(page);
  });

  test("a weight pulled off the rail hangs where it's let go, and the two change ends by hand", async ({ page }) => {
    await page.clock.install();
    await whole(page);
    await atRest(page);
    /** Takes hold in one place and lets go in another, with the hand still. */
    const pull = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 20 });
      await page.waitForTimeout(120);
      await page.mouse.move(to.x + 1, to.y);
      await page.mouse.up();
    };
    const { box, room } = await laidOut(page);
    const over = (which: 0 | 1) => ({ x: box.x + room.middle + (which ? 0.7 : -0.7) * room.arm, y: box.y + room.pivot + room.fall * 0.4 });
    await pull(await middleOf(driver(page, HAMILTON)), over(1));
    await expect(headline(page)).toHaveText("Antonelli beat Hamilton by 159.");
    await expect(side(page, 0)).toContainText("Antonelli");
    await expect(side(page, 1)).toContainText("Hamilton");
    await expect(page).toHaveURL(/drivers=antonelli,hamilton$/);
    await page.mouse.move(2, 2);
    await atRest(page);
    // He's hanging there: the words are about him under the mouse
    const his = await weight(page, 1, 159);
    await page.mouse.move(his.x, his.y);
    await expect(words(page)).toContainText("Lewis Hamilton");

    // The other one, from his end to this one: they change places
    await pull(await weight(page, 0, 159), over(1));
    await expect(side(page, 0)).toContainText("Hamilton");
    await expect(side(page, 1)).toContainText("Antonelli");
    await expect(headline(page)).toHaveText("Antonelli beat Hamilton by 159.");
    await expect(page).toHaveURL(/drivers=hamilton,antonelli$/);
    // He was picked, and he still is on his other side
    await against(page, "Hamilton");
    await page.mouse.move(2, 2);
    await atRest(page);

    // Let go down at the rail, one goes back to his hook
    const leclerc = await middleOf(driver(page, LECLERC));
    await page.mouse.move(leclerc.x, leclerc.y);
    await page.mouse.down();
    await page.mouse.move(leclerc.x + 30, leclerc.y - 90, { steps: 8 });
    await page.mouse.move(leclerc.x, leclerc.y + 5, { steps: 8 });
    await page.mouse.up();
    await atRest(page);
    await expect(page).toHaveURL(/drivers=hamilton,antonelli$/);
    await expect(headline(page)).toHaveText("Antonelli beat Hamilton by 159.");
    await driver(page, LECLERC).click();
    await expect(page).toHaveURL(/drivers=hamilton,leclerc$/);
  });

  test("a quick hand that stops before it lets go throws nothing: he hangs on the side he's over", async ({ page }) => {
    await page.clock.install();
    await whole(page);
    await atRest(page);
    const { box, room } = await laidOut(page);
    const from = await middleOf(driver(page, HAMILTON));
    const to = { x: box.x + room.middle - Math.min(40, room.arm * 0.2), y: box.y + room.pivot + room.fall * 0.4 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x - room.arm * 0.6, to.y, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 3 });
    await page.waitForTimeout(300);
    await page.mouse.up();
    await expect(page).toHaveURL(/drivers=hamilton,max_verstappen$/);
    await expect(headline(page)).toHaveText("Verstappen beat Hamilton by 58.");
  });
});
