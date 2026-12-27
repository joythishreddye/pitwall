import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { SeasonTable } from "../lib/schemas/season-table";

// The Standings page: a season's championship as a car in the air of a wind tunnel, one line a driver. A mouse, a finger
// or the arrow keys pull the car or the scale under it and the season runs back; every driver and team is in a list below.
// This suite runs with "reduce motion" on, so the lines are there at once; one block turns motion on for the opening.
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
const names = (page: Page) => page.getByRole("group", { name: "Drivers in championship order" }).getByRole("link");
const name = (page: Page, ref: string) => page.locator(`a[data-driver="${ref}"]`);
const corner = (page: Page) => page.getByRole("region", { name: "The driver shown" });
/** What a screen reader is told without going there */
const said = (page: Page, words: string) => page.getByRole("status").filter({ hasText: words });
const scale = (page: Page) => page.getByRole("slider", { name: "Race weekend" });
const car = (page: Page) => page.locator('[data-s="art"]');
const width = (page: Page) => page.viewportSize()?.width ?? 0;
const api = (file: string) => path.join(test.info().project.testDir, "fixtures/api", file);
const saved = async (file: string) => JSON.parse(await readFile(api(file), "utf8")) as SeasonTable;
const MONACO = 5;
/** Between Las Vegas and Qatar, and before the season */
const PART_WAY = new Date("2026-11-25T18:00:00Z");
const WINTER = new Date("2026-01-20T18:00:00Z");

/** 2026 with all its races run */
async function whole(page: Page, address = "/standings") {
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ path: api("seasons-2026-races-final.json") }));
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ path: api("standings-2026-table-final.json") }));
  await page.goto(address);
  await expect(scale(page)).toBeVisible();
}

async function boxOf(it: Locator) {
  const box = await it.boundingBox();
  if (!box) throw new Error("it has no place on the page");
  return box;
}

/** Where a race's notch is on the scale. */
async function notch(page: Page, race: number, of = 23) {
  const box = await boxOf(scale(page));
  return { x: box.x + ((race + 0.5) / of) * box.width, y: box.y + box.height / 2 };
}

/** Which way the front wheel stands on the screen, in degrees; more is clockwise. */
const wheel = (page: Page) =>
  page.locator('[data-s="front"]').evaluate((el) => {
    const { a, b } = (el as SVGGraphicsElement).getScreenCTM() as DOMMatrix;
    return (Math.atan2(b, a) * 180) / Math.PI;
  });
/** How far clockwise the wheel turned from one stand to another, taking the short way round. */
const turned = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("a season opens on how it was won, its champion on the car", async ({ page }) => {
  await whole(page);
  await expect(headline(page)).toHaveText("Antonelli won by 101 points.");
  await expect(page.getByText("Antonelli took the lead from Russell in Suzuka and kept it.")).toBeVisible();
  await expect(names(page)).toHaveCount(25);
  await expect(names(page).first()).toHaveAccessibleName(/^1st, Andrea Kimi Antonelli, \d+ points, 10 wins$/);
  for (const text of ["1st", "Andrea Kimi Antonelli", "Mercedes", "10 wins", "Won 5 in a row, from Shanghai to Monte Carlo."]) {
    await expect(corner(page)).toContainText(text);
  }
  await expect(car(page).locator("text")).toHaveText("ANT");
  await expect(car(page).locator("g[data-slot]")).toHaveCount(25);
  // Nothing waits to be drawn with reduced motion, the light on his line included
  await expect(car(page).locator("[data-glint]")).toBeVisible();
  await expect(scale(page)).toHaveAttribute("aria-valuetext", /^Race 23 of 23, Abu Dhabi Grand Prix, Dec 6\. Andrea Kimi Antonelli took \d+ points that weekend\.$/);
  // His name goes to his own page
  await corner(page).getByRole("link", { name: "Andrea Kimi Antonelli" }).click();
  await expect(page).toHaveURL(/\/drivers\/antonelli$/);
});

test("the browser's back comes back to the page after a jump down it", async ({ page }) => {
  await whole(page);
  const down = page.getByRole("link", { name: "Full standings" });
  const jump = async () => {
    await down.click();
    await expect(page).toHaveURL(/#list$/);
    await expect(page.getByRole("heading", { level: 2 })).toBeInViewport();
    // What the router keeps with a place in the history, and what it needs to come back to one
    await expect.poll(() => page.evaluate(() => window.history.state !== null)).toBe(true);
  };
  await jump();
  await page.locator("#drivers tbody a").first().click();
  await expect(page).toHaveURL(/\/drivers\/antonelli$/);
  await expect(headline(page)).not.toHaveText("Antonelli won by 101 points.");
  await page.goBack();
  await expect(page).toHaveURL(/\/standings#list$/);
  await expect(headline(page)).toHaveText("Antonelli won by 101 points.");
  // Up, down twice, and on to another season
  await page.getByRole("link", { name: "Back to the car" }).click();
  await expect(page).toHaveURL(/#top$/);
  await jump();
  await jump();
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli won by 101 points.");
});

for (const season of [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]) {
  test(`${season} comes whole: everyone round the car and in the list, with the official places and points`, async ({ page }) => {
    const { drivers, teams, rounds } = await saved(`standings-${season}-table.json`);
    await page.goto(`/standings?season=${season}`);
    await expect(headline(page)).toHaveText(new RegExp(`^${drivers[0].surname} won by [\\d.]+ points\\.$`));
    await expect(page.getByRole("navigation", { name: "Seasons" }).getByRole("link", { name: String(season) })).toHaveAttribute("aria-current", "page");
    await expect(scale(page)).toHaveAttribute("aria-valuemax", String(rounds.length));
    const said = await names(page).evaluateAll((all) => all.map((a) => a.getAttribute("aria-label")));
    expect(said).toHaveLength(drivers.length);
    drivers.forEach((d, i) => {
      expect(said[i]).toMatch(new RegExp(`^${d.position}(st|nd|rd|th), .*${d.surname}, ${d.points} points?, ${d.wins} wins?$`));
    });
    // Nobody's name runs out of its plate, or over the points beside it
    const cut = await names(page).evaluateAll((all) =>
      all.flatMap((a) => {
        const parts = [...a.querySelectorAll(":scope > span > span")].filter((el) => el.checkVisibility());
        const plate = a.getBoundingClientRect();
        return parts.flatMap((el, i) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const { left, right } = range.getBoundingClientRect();
          const next = parts[i + 1]?.getBoundingClientRect().left ?? plate.right + 2;
          return left < plate.left - 2 || right > next ? [`${a.textContent} ${left} ${right} ${next}`] : [];
        });
      }),
    );
    expect(cut).toEqual([]);
    // Both lists, by their first and last cells
    const list = (id: string) =>
      page.locator(`#${id} tbody tr`).evaluateAll((rows) =>
        rows.map((row) => {
          const cells = [...row.querySelectorAll("td")].map((td) => td.textContent ?? "");
          return { place: cells[0], points: cells.at(-2), behind: cells.at(-1), wins: cells.at(-3) };
        }),
      );
    for (const [id, table] of [["drivers", drivers], ["teams", teams]] as const) {
      const told = (await list(id)).map((row) => [row.place, row.points, row.behind, row.wins].map(Number));
      expect(told).toEqual(table.map((it) => [it.position, it.points, table[0].points - it.points, it.wins]));
    }
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
}

/** The race the marker stands on, counted from 1; its words come from elsewhere. */
const marked = (page: Page) => page.locator('[data-s="needle"]').evaluate((el) => Math.round((parseFloat((el as HTMLElement).style.transform.slice("translateX(".length)) / 100) * 22) + 1);

test("a season left on an earlier race comes back on it, marker and words alike", async ({ page }) => {
  await whole(page);
  await scale(page).focus();
  for (let i = 0; i < 17; i++) await page.keyboard.press("ArrowLeft");
  await expect(scale(page)).toHaveAttribute("aria-valuenow", String(MONACO + 1));
  expect(await marked(page)).toBe(MONACO + 1);
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  // A look at somebody in the other season, and a race gone to in it, are that season's
  await name(page, "hamilton").focus();
  await scale(page).focus();
  await page.keyboard.press("Home");
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "1");
  await page.goBack();
  await expect(page.getByText("Antonelli won in Monte Carlo and took 25 points from the weekend.")).toBeVisible();
  await expect(scale(page)).toHaveAttribute("aria-valuenow", String(MONACO + 1));
  expect(await marked(page)).toBe(MONACO + 1);
});

test("a season pressed twice is one step for the browser's back, and keeps the race it was left on", async ({ page }) => {
  await whole(page);
  await scale(page).focus();
  await page.keyboard.press("Home");
  await page.getByRole("link", { name: "2021", exact: true }).dblclick();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  await page.goBack();
  await expect(scale(page)).toHaveAttribute("aria-valuetext", /^Race 1 of 23, Australian Grand Prix/);
  await page.goForward();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  // By the second press the season is there already
  await page.getByRole("link", { name: "2026", exact: true }).dblclick({ delay: 60 });
  await expect(scale(page)).toHaveAttribute("aria-valuetext", /^Race 1 of 23, Australian Grand Prix/);
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "1");
});

test("the open season pressed again begins afresh: nobody picked, and back at its end", async ({ page }) => {
  await whole(page, "/standings?season=2026&driver=piastri");
  await expect(corner(page)).toContainText("Oscar Piastri");
  await scale(page).focus();
  await page.keyboard.press("Home");
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "1");
  const steps = await page.evaluate(() => history.length);
  await page.getByRole("link", { name: "2026", exact: true }).click();
  await expect(page).toHaveURL(/\/standings\?season=2026$/);
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "23");
  await expect.poll(() => marked(page)).toBe(23);
  await expect(headline(page)).toHaveText("Antonelli won by 101 points.");
  await expect(corner(page)).toContainText("Andrea Kimi Antonelli");
  await expect(names(page).locator("[aria-current]")).toHaveCount(0);
  expect(await page.evaluate(() => history.length)).toBe(steps);
  // The focus and the link stay as they were, so it says where it went
  await expect(page.getByRole("status").filter({ hasText: "Abu Dhabi Grand Prix. Antonelli won by 101 points." })).toHaveCount(1);
});

test("a season is one click away, and the browser's back brings the last one", async ({ page }) => {
  await whole(page);
  const years = page.getByRole("navigation", { name: "Seasons" });
  await expect(years.getByRole("link")).toHaveText(["2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"]);
  await years.getByRole("link", { name: "2021" }).click();
  await expect(page).toHaveURL(/\/standings\?season=2021$/);
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  await expect(page.getByText("Verstappen and Hamilton went into Abu Dhabi level on points.")).toBeVisible();
  await expect(years.getByRole("link", { name: "2021" })).toBeFocused();
  // The focus stays on the year, so what came says itself
  await expect(said(page, "2021: Verstappen won by 8 points.")).toBeAttached();
  await expect(years.getByRole("link", { name: "2021" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli won by 101 points.");
});

test("a hand on the scale runs the season back, and the car's wheels roll with it", async ({ page }) => {
  await whole(page);
  const from = await notch(page, 22);
  const to = await notch(page, MONACO);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await expect(headline(page)).toHaveText(/^Antonelli led by \d+ points\.$/);
  await expect(page.getByText("Antonelli won in Monte Carlo and took 25 points from the weekend.")).toBeVisible();
  await expect(scale(page)).toHaveAttribute("aria-valuenow", String(MONACO + 1));
  // Everyone is where he was that day
  const { drivers } = await saved("standings-2026-table-final.json");
  const then = drivers.filter((d) => d.places[MONACO] !== null).sort((a, b) => Number(a.places[MONACO]) - Number(b.places[MONACO]));
  const order = () => names(page).evaluateAll((all) => all.map((a) => (a as HTMLElement).dataset.driver));
  expect((await order()).slice(0, then.length)).toEqual(then.map((d) => d.ref));
  await page.mouse.up();
  // Let go, it stays there
  await page.mouse.move(to.x + 60, to.y);
  await expect(scale(page)).toHaveAttribute("aria-valuenow", String(MONACO + 1));

  // One race on, the wheels turn clockwise: the car faces right. One race back, the other way.
  await scale(page).focus();
  for (const [key, way] of [["ArrowRight", 1], ["ArrowRight", 1], ["ArrowLeft", -1]] as const) {
    const before = await wheel(page);
    await page.keyboard.press(key);
    await expect.poll(async () => turned(before, await wheel(page)) * way).toBeGreaterThan(5);
  }
  await expect(scale(page)).toHaveAttribute("aria-valuenow", String(MONACO + 2));
  if (width(page) <= 1000) return;
  // The buttons beside the race say where they went
  await page.getByRole("button", { name: "Previous race" }).click();
  await expect(scale(page)).toHaveAttribute("aria-valuenow", String(MONACO + 1));
  await expect(page.getByRole("status").filter({ hasText: /^Monaco Grand Prix\. Antonelli led by \d+ points\.$/ })).toBeAttached();
});

test("a hand on the car pulls the season too, to its first race and no further", async ({ page }) => {
  await whole(page);
  const box = await boxOf(car(page));
  const at = { x: box.x + box.width * 0.8, y: box.y + box.height * 0.5 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - box.width * 0.2, at.y, { steps: 6 });
  await expect.poll(async () => Number(await scale(page).getAttribute("aria-valuenow"))).toBeLessThan(18);
  await page.mouse.move(at.x - box.width * 0.75, at.y, { steps: 6 });
  await page.mouse.up();
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "1");
  await expect(headline(page)).toHaveText("Russell led by 7 points.");
  // The four who hadn't raced by then wait after everyone who had
  await expect(names(page).last()).toHaveAccessibleName(/^Yet to race, /);
  await expect(name(page, "antonelli")).toHaveAccessibleName(/^2nd, Andrea Kimi Antonelli, 18 points, 0 wins$/);
});

test("a driver under the mouse is on the car while it's there; a click keeps him, and the address does too", async ({ page }) => {
  await whole(page);
  if (width(page) > 1000) {
    await name(page, "norris").hover();
    await expect(car(page).locator("text")).toHaveText("NOR");
    await expect(corner(page)).toContainText("Lando Norris");
    await page.mouse.move(5, 5);
    await expect(car(page).locator("text")).toHaveText("ANT");
  }
  await name(page, "piastri").click();
  await page.mouse.move(5, 5);
  await expect(page).toHaveURL(/\/standings\?season=2026&driver=piastri$/);
  await expect(car(page).locator("text")).toHaveText("PIA");
  await expect(name(page, "piastri")).toHaveAttribute("aria-current", "true");
  // He stays as the season runs back: a race he didn't start says so
  await scale(page).focus();
  await page.keyboard.press("Home");
  await expect(corner(page)).toContainText("Didn’t start in Melbourne.");
  await page.reload();
  await expect(car(page).locator("text")).toHaveText("PIA");
  await name(page, "piastri").focus();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/standings\?season=2026$/);
  await expect(name(page, "piastri")).not.toHaveAttribute("aria-current");
});

/** Puts the mouse on a driver's name, as one going by does. */
async function over(page: Page, ref: string) {
  const { x, y, width: wide, height } = await boxOf(name(page, ref));
  await page.mouse.move(x + wide / 2, y + height / 2);
}

test("a mouse going by doesn't put another driver's page behind the name the keys are on", async ({ page }) => {
  await whole(page);
  const his = corner(page).getByRole("link", { name: /Lewis Hamilton/ });
  await over(page, "hamilton");
  await expect(his).toBeVisible();
  await scale(page).focus();
  while (!(await his.evaluate((el) => el === document.activeElement))) await page.keyboard.press("Tab");
  await over(page, "russell");
  await expect(his).toBeFocused();
  // One that rests on a name and then moves to the next is still going by
  await page.waitForTimeout(700);
  await over(page, "piastri");
  await expect(his).toBeFocused();
  await page.mouse.move(2, 2);
  await expect(his).toBeFocused();
  // One that goes on from driver to driver is a hand, and has its say while it's there
  for (let k = 0; k < 9; k++) {
    await over(page, k % 2 ? "russell" : "piastri");
    await page.waitForTimeout(100);
  }
  await expect(corner(page)).toContainText("Oscar Piastri");
  await page.mouse.move(2, 2);
  await expect(his).toBeFocused();
  // Once the focus has left it, he's gone too, and the mouse has its say again
  await page.keyboard.press("Shift+Tab");
  await expect(corner(page)).toContainText("Andrea Kimi Antonelli");
  await over(page, "russell");
  await expect(corner(page)).toContainText("George Russell");
});

test("a mouse going by gives the keys their driver back when it has gone", async ({ page }) => {
  await whole(page);
  await name(page, "antonelli").focus();
  await page.keyboard.press("ArrowDown");
  const second = names(page).nth(1);
  const his = (await second.getAttribute("data-driver")) ?? "";
  await expect(corner(page)).toContainText(/^2nd/);
  await over(page, "piastri");
  await expect(corner(page)).toContainText("Oscar Piastri");
  // The one stop for Tab stays with the keys
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute("tabindex", "0");
  await page.mouse.move(2, 2);
  await expect(corner(page)).toContainText(/^2nd/);
  // The last to move has its say, wherever the mouse rests
  await over(page, "piastri");
  await page.keyboard.press("Home");
  await expect(name(page, his)).toBeFocused();
  await expect(corner(page).getByRole("link").first()).toHaveAttribute("href", `/drivers/${his}`);
});

test("Escape straight after Enter lets go of the driver", async ({ page }) => {
  await whole(page);
  await name(page, "antonelli").focus();
  await page.keyboard.press("ArrowDown");
  // Closer together than the address takes to reach the page
  await names(page).nth(1).evaluate(async (el) => {
    for (const key of ["Enter", "Escape"]) {
      el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve));
    }
  });
  await expect(page).toHaveURL(/\/standings\?season=2026$/);
  await expect(names(page).locator("[aria-current]")).toHaveCount(0);
  await expect(corner(page)).toContainText("Andrea Kimi Antonelli");
});

test("a race a driver wasn't in isn't told as one he scored nothing in", async ({ page }) => {
  await whole(page, "/standings?driver=piastri");
  await scale(page).focus();
  await page.keyboard.press("Home");
  await expect(scale(page)).toHaveAttribute("aria-valuetext", /Melbourne|Australian/);
  await expect(scale(page)).toHaveAttribute("aria-valuetext", /Oscar Piastri didn’t race that weekend\.$/);
  await expect(page.getByText(/ pts$/)).toHaveCount(0);
});

test("a line in the air belongs to a driver: a click on it keeps him, in the season he was picked in", async ({ page }) => {
  await whole(page);
  // Where the third line is on its own, out in front of the car
  const at = await car(page).locator('g[data-slot="2"] path').last().evaluate((el) => {
    const line = el as SVGPathElement;
    const p = line.getPointAtLength(line.getTotalLength() * 0.03).matrixTransform(line.getScreenCTM() as DOMMatrix);
    return { x: p.x, y: p.y };
  });
  // A hand is on it first, and sees whose it is: in the frame a line is drawn in, the browser can still miss it
  await page.mouse.move(at.x, at.y);
  await expect(corner(page)).toContainText("3rd");
  await page.mouse.down();
  await page.mouse.up();
  const third = await names(page).nth(2).getAttribute("data-driver");
  await expect(page).toHaveURL(new RegExp(`driver=${third}$`));
  // Another season asks for nobody, and so does this one when it's come back to by its year
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  await page.getByRole("link", { name: "2026", exact: true }).click();
  await expect(corner(page)).toContainText("Andrea Kimi Antonelli");
});

test("the arrow keys go from race to race and driver to driver, and Enter keeps one", async ({ page }) => {
  await whole(page);
  await scale(page).focus();
  for (const [key, race] of [["ArrowLeft", 22], ["PageDown", 19], ["PageUp", 22], ["Home", 1], ["ArrowLeft", 1], ["End", 23], ["ArrowRight", 23]] as const) {
    await page.keyboard.press(key);
    await expect(scale(page)).toHaveAttribute("aria-valuenow", String(race));
  }
  // The names are one stop, at the driver shown, and the focus stays with him as the season moves
  await name(page, "antonelli").focus();
  await page.keyboard.press("ArrowDown");
  await expect(names(page).nth(1)).toBeFocused();
  const second = await names(page).nth(1).getAttribute("data-driver");
  await page.keyboard.press("Home");
  await expect(name(page, second ?? "")).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "After Melbourne" })).toBeAttached();
  // The scale says its own race, so nothing else does
  await scale(page).focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("status").filter({ hasText: "After" })).toHaveCount(0);
  await page.keyboard.press("Home");
  await name(page, second ?? "").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`driver=${second}$`));
  // The browser's own keys are left alone
  await page.keyboard.press("Tab");
  await expect(names(page).locator("visible=true").and(page.locator(":focus"))).toHaveCount(0);
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true });

  test("next season's year has room of its own once its races are listed", async ({ page }) => {
    await page.route("**/api/v1/seasons", (route) => route.fulfill({ json: [{ year: 2027, race_count: 24 }, { year: 2026, race_count: 23 }] }));
    await page.route("**/api/v1/standings/2027/table", (route) => route.fulfill({ json: { season: 2027, rounds: [], drivers: [], teams: [] } }));
    await page.route("**/api/v1/seasons/2027/races", (route) => route.fulfill({ json: [] }));
    // As much as a phone's browser leaves of its screen
    await page.setViewportSize({ width: width(page), height: 740 });
    await whole(page);
    const next = page.getByRole("link", { name: "2027", exact: true });
    const [years, story] = [await boxOf(next), await boxOf(headline(page))];
    if (width(page) < 760) expect(years.y + years.height).toBeLessThanOrEqual(story.y);
    // A window with rows of names is as tall as they need, one more row of years and all
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    const ends = await names(page).evaluateAll((all) => Math.max(...all.map((el) => el.getBoundingClientRect().bottom)));
    expect(ends).toBeLessThanOrEqual((await boxOf(page.locator("#list"))).y);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await next.tap();
    await expect(headline(page)).toHaveText("No standings for 2027.");
  });

  test("a tap keeps a driver, and a tap on the scale goes to that race", async ({ page }) => {
    await whole(page);
    await name(page, "leclerc").tap();
    await expect(page).toHaveURL(/driver=leclerc$/);
    await expect(car(page).locator("text")).toHaveText("LEC");
    const { x, y } = await notch(page, MONACO);
    await page.touchscreen.tap(x, y);
    await expect(scale(page)).toHaveAttribute("aria-valuenow", String(MONACO + 1));
    // The page still scrolls under a finger that goes up or down on the car
    for (const it of [car(page), scale(page)]) await expect(it).toHaveCSS("touch-action", "pan-y pinch-zoom");
  });

  test("a finger that scrolls the page from the scale leaves the season alone, and one that goes along it doesn't", async ({ page }) => {
    await whole(page);
    const { x, y } = await notch(page, MONACO);
    const finger = await page.context().newCDPSession(page);
    const swipe = (xDistance: number, yDistance: number) =>
      finger.send("Input.synthesizeScrollGesture", { x, y, xDistance, yDistance, gestureSourceType: "touch", speed: 1200 });
    await swipe(0, -160);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
    await expect(scale(page)).toHaveAttribute("aria-valuenow", "23");
    await page.evaluate(() => window.scrollTo(0, 0));
    await swipe(60, 0);
    await expect(scale(page)).not.toHaveAttribute("aria-valuenow", "23");
  });
});

test("part-way through a season: who leads, the races to go, and none of them reached", async ({ page }) => {
  await page.clock.setFixedTime(PART_WAY);
  await page.goto("/standings");
  await expect(headline(page)).toHaveText("Antonelli leads by 98 points.");
  await expect(page.getByText("Verstappen won in Las Vegas and took 25 points from the weekend. 2 races to go.")).toBeVisible();
  await expect(scale(page)).toHaveAttribute("aria-valuemax", "21");
  await expect(scale(page)).toHaveAttribute("aria-valuetext", /^Race 21 of 23, /);
  // Past the last race that's been run there's nowhere to go
  const { x, y } = await notch(page, 22);
  await page.mouse.click(x, y);
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "21");
  await expect(corner(page)).toContainText(/^1st/);
  // Qatar has been run and its result isn't in
  await page.clock.setFixedTime(new Date("2026-11-30T00:00:00Z"));
  await page.reload();
  await expect(page.getByText(/ 1 result to come, 1 race to go\.$/)).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  const told = async (race: number, words: string) => {
    await page.locator(`#drivers tbody tr:first-child [data-weekend="${race}"]`).hover();
    await expect(page.getByText(words).filter({ visible: true })).toBeVisible();
  };
  await told(21, "Its result is to come.");
  await told(22, "Still to come.");
  // Then it is, a while before the points it paid
  const races = JSON.parse(await readFile(api("seasons-2026-races-final.json"), "utf8")) as { round: number; winner: { surname: string } | null }[];
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ json: races.map((r) => (r.round === 23 ? { ...r, winner: null } : r)) }));
  await page.reload();
  await expect(page.getByText(/ 1 race to count, 1 race to go\.$/)).toBeVisible();
  await told(21, `${races[21].winner?.surname} won. The points are to come.`);
});

/** Goes to 2026 after its 21st race, and gives back what brings the last two in. */
async function waiting(page: Page) {
  await page.clock.install({ time: PART_WAY });
  await page.goto("/standings");
  await expect(headline(page)).toHaveText("Antonelli leads by 98 points.");
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  // Two minutes on, what's known of 2026 is old: it shows at once and is asked for again
  await page.clock.fastForward("02:00");
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  for (const [asked, file] of [["seasons/2026/races", "seasons-2026-races-final.json"], ["standings/2026/table", "standings-2026-table-final.json"]]) {
    await page.route(`**/api/v1/${asked}`, async (route) => {
      await held;
      await route.fulfill({ path: api(file) });
    });
  }
  await page.goBack();
  await expect(headline(page)).toHaveText("Antonelli leads by 98 points.");
  return () => answer();
}

test("the focus goes with its driver when new results change his place", async ({ page }) => {
  const answer = await waiting(page);
  await scale(page).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(name(page, "hamilton")).toBeFocused();
  await expect(corner(page)).toContainText(/^3rd/);
  answer();
  await expect(scale(page)).toHaveAttribute("aria-valuemax", "23");
  await expect(corner(page)).toContainText(/^5th/);
  await expect(corner(page)).toContainText("Lewis Hamilton");
  await expect(name(page, "hamilton")).toBeFocused();
});

/** Goes to a hand that's just pressed the car at 2026's 21st race, with `answer` to bring the last two in. */
async function pressed(page: Page) {
  const answer = await waiting(page);
  const { x, y, width: wide, height } = await boxOf(car(page));
  const [from, down] = [x + wide * 0.75, y + height * 0.5];
  await page.mouse.move(from, down);
  await page.mouse.down();
  return { answer, to: (part: number, steps: number) => page.mouse.move(from - wide * part, down, { steps }) };
}

test("a hand on the car keeps it when new results come in", async ({ page }) => {
  const { answer, to } = await pressed(page);
  await to(0.1, 5);
  // Half of the car's width is the whole season, so a tenth of it is four races and a bit back from the 21st
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "17");
  answer();
  await expect(scale(page)).toHaveAttribute("aria-valuemax", "23");
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "17");
  await to(0.6, 10);
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "1");
  await page.mouse.up();
  await expect(car(page)).not.toHaveAttribute("data-pulling");
});

test("a hand that has only pressed the car keeps its race too, and the marker and the words agree on it", async ({ page }) => {
  const { answer } = await pressed(page);
  answer();
  await expect(scale(page)).toHaveAttribute("aria-valuemax", "23");
  await page.mouse.up();
  await expect(scale(page)).toHaveAttribute("aria-valuenow", "21");
  await expect(headline(page)).toHaveText("Antonelli led by 98 points.");
  const along = await page.locator('[data-s="needle"]').evaluate((el) => parseFloat((el as HTMLElement).style.transform.slice("translateX(".length)));
  expect(along).toBeCloseTo((20 / 22) * 100, 1);
});

test("standings that don't load say so, and load on another try", async ({ page }) => {
  failedOnPurpose = /\/api\/v1\/standings\/2026\/table/;
  let down = true;
  await page.route("**/api/v1/standings/2026/table", (route) => (down ? route.fulfill({ status: 503, json: { detail: "busy" } }) : route.continue()));
  await page.goto("/standings");
  await expect(headline(page)).toHaveText("Couldn’t load the standings.");
  await expect(said(page, "Couldn’t load the standings.")).toBeAttached();
  await expect(scale(page)).toHaveCount(0);
  await expect(page.locator("#list")).toHaveCount(0);
  // The other seasons are still a press away
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  await page.goBack();
  await expect(headline(page)).toHaveText("Couldn’t load the standings.");
  // It fails again, and the keyboard is where it was
  const again = page.getByRole("button", { name: "Try again" });
  await again.focus();
  const failed = page.waitForResponse("**/api/v1/standings/2026/table");
  await page.keyboard.press("Enter");
  await failed;
  await expect(again).toBeFocused();
  down = false;
  await page.keyboard.press("Enter");
  await expect(headline(page)).toHaveText("Antonelli leads by 98 points.");
});

test("a season that had no standings and then failed to load is asked for again", async ({ page }) => {
  failedOnPurpose = /\/api\/v1\/standings\/2026\/table/;
  await page.clock.install({ time: WINTER });
  let answer: "none" | "down" | "all" = "none";
  await page.route("**/api/v1/standings/2026/table", (route) => {
    if (answer === "none") return route.fulfill({ json: { season: 2026, rounds: [], drivers: [], teams: [] } });
    return answer === "down" ? route.fulfill({ status: 503, json: { detail: "busy" } }) : route.continue();
  });
  await page.goto("/standings");
  await expect(headline(page)).toHaveText("No points yet in 2026.");
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
  answer = "down";
  await page.clock.fastForward("02:00");
  await page.goBack();
  await expect(headline(page)).toHaveText("Couldn’t load the standings.");
  answer = "all";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(headline(page)).toHaveText("Antonelli leads by 98 points.");
});

test("standings whose races aren't in the calendar didn't load, and come with it", async ({ page }) => {
  let whole = false;
  await page.route("**/api/v1/seasons/2026/races", (route) => (whole ? route.continue() : route.fulfill({ json: [] })));
  await page.goto("/standings");
  await expect(headline(page)).toHaveText("Couldn’t load the standings.");
  whole = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(headline(page)).toHaveText("Antonelli leads by 98 points.");
});

test("a season not begun, and one nobody has, say so and lead to one that's there", async ({ page }) => {
  await page.clock.setFixedTime(WINTER);
  const none = (season: number) => ({ season, rounds: [], drivers: [], teams: [] });
  await page.route("**/api/v1/standings/2026/table", (route) => route.fulfill({ json: none(2026) }));
  await page.goto("/standings");
  await expect(headline(page)).toHaveText("No points yet in 2026.");
  await expect(page.getByText("The first race is in Melbourne, Mar 8.")).toBeVisible();
  // The day after it, with no standings stored yet
  await page.clock.setFixedTime(new Date("2026-03-09T00:00:00Z"));
  await page.reload();
  await expect(headline(page)).toHaveText("No standings yet for 2026.");
  await expect(page.getByText("The season has begun, but its standings aren’t in yet.")).toBeVisible();
  await page.getByRole("link", { name: "See the 2025 season" }).click();
  await expect(headline(page)).toHaveText(/^\S+ won by \d+ points\.$/);
  // A season long over whose standings were never stored hasn't just begun
  await page.route("**/api/v1/standings/2018/table", (route) => route.fulfill({ json: none(2018) }));
  await page.goto("/standings?season=2018");
  await expect(headline(page)).toHaveText("No standings for 2018.");
  await expect(said(page, "No standings for 2018.")).toBeAttached();
  await expect(page.getByText("Its races have been run, but its standings aren’t here.")).toBeVisible();

  failedOnPurpose = /\/api\/v1\/seasons\/2031\/races/;
  await page.route("**/api/v1/standings/2031/table", (route) => route.fulfill({ json: none(2031) }));
  await page.goto("/standings?season=2031");
  await expect(headline(page)).toHaveText("No standings for 2031.");
  await page.getByRole("link", { name: "See the 2026 season" }).click();
  await expect(headline(page)).toHaveText("No standings yet for 2026.");
  // Back to it, it's asked for again, and it's nobody's season until that's answered too
  let asked = false;
  await page.route("**/api/v1/seasons/2031/races", () => {
    asked = true;
  });
  await page.goBack();
  await expect.poll(() => asked).toBe(true);
  await expect(headline(page)).toHaveText("No standings for 2031.");
});

test("a season picked offline says it didn't load, and comes once the connection is back; one already here stays", async ({ page, context }) => {
  failedOnPurpose = /./;
  const start = new Date("2026-12-12T18:00:00Z");
  await page.clock.setFixedTime(start);
  await whole(page);
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Couldn’t load the standings.");
  // Older than the page keeps an answer without asking again, so it asks, and that fails
  await page.clock.setFixedTime(new Date(start.getTime() + 20 * 60_000));
  const asked = page.waitForRequest("**/api/v1/standings/2026/table");
  await page.getByRole("link", { name: "2026", exact: true }).click();
  await asked;
  await expect(headline(page)).toHaveText("Antonelli won by 101 points.");
  await page.waitForTimeout(300);
  await expect(headline(page)).toHaveText("Antonelli won by 101 points.");
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await context.setOffline(false);
  await expect(headline(page)).toHaveText("Verstappen won by 8 points.");
});

test("it says it's loading, but not at once, and the car stays where it is when the season comes", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/v1/standings/2026/table", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/standings");
  await expect(page.getByText("Loading the season…")).toBeVisible();
  const before = await boxOf(car(page));
  release();
  await expect(headline(page)).toHaveText("Antonelli leads by 98 points.");
  // A headline is as tall as its words let it be, so a few px
  const after = await boxOf(car(page));
  const middle = ({ y, height }: { y: number; height: number }) => y + height / 2;
  expect(Math.abs(middle(after) - middle(before))).toBeLessThanOrEqual(4);
  expect([after.x, after.width]).toEqual([before.x, before.width]);
});

test("the full list says what each weekend gave where there's room, and whose race it was", async ({ page }) => {
  await whole(page);
  if (width(page) > 760) await expect(page.getByRole("link", { name: "Full standings" })).toHaveAttribute("href", "#list");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("2026 standings");
  await expect(page.locator("#drivers tbody tr")).toHaveCount(25);
  await expect(page.locator("#teams tbody tr")).toHaveCount(11);
  await expect(page.locator("#drivers tbody a").first()).toHaveAttribute("href", "/drivers/antonelli");

  // A desktop's window, whatever this one is: the drivers with every weekend, then the teams in their place
  await page.setViewportSize({ width: 1440, height: 900 });
  const weekend = (list: string, row: number, race: number) => page.locator(`#${list} tbody tr:nth-child(${row}) [data-weekend="${race}"]`);
  await expect(weekend("drivers", 1, MONACO)).toHaveText("25, won");
  const piastri = page.locator("#drivers tbody tr").filter({ hasText: "Oscar Piastri" });
  await expect(piastri.locator('[data-weekend="0"]')).toHaveText("");
  await weekend("drivers", 1, MONACO).hover();
  const monaco = page.getByText("Monte Carlo, Jun 7. Antonelli won.").filter({ visible: true });
  await expect(monaco).toBeVisible();
  // The keys go along the weekends too, from one stop
  await page.mouse.move(0, 0);
  await expect(monaco).toHaveCount(0);
  const heads = page.locator("#drivers th[data-weekend]");
  await expect(page.locator('#drivers th[data-weekend][tabindex="0"]')).toHaveCount(1);
  await heads.first().focus();
  await page.keyboard.press("End");
  await expect(heads.last()).toBeFocused();
  await page.keyboard.press("Home");
  for (let k = 0; k < MONACO; k++) await page.keyboard.press("ArrowRight");
  await expect(heads.nth(MONACO)).toBeFocused();
  await expect(heads.nth(MONACO)).toHaveAccessibleName("Round 6, Monte Carlo, Jun 7. Antonelli won.");
  await expect(monaco).toBeVisible();
  // A mouse that goes by has its say while it's there, and no longer
  await weekend("drivers", 1, 0).hover();
  await expect(monaco).toHaveCount(0);
  await page.mouse.move(0, 0);
  await expect(monaco).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(monaco).toHaveCount(0);
  await expect(page.locator("#teams")).toBeHidden();
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByRole("button", { name: "Teams" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#drivers")).toBeHidden();
  await expect(weekend("teams", 1, MONACO)).toBeVisible();
  // A big one: both, side by side, ending together
  await page.setViewportSize({ width: 1910, height: 950 });
  await expect(page.getByRole("button", { name: "Teams" })).toBeHidden();
  const [drivers, teams] = [await boxOf(page.locator("#drivers table")), await boxOf(page.locator("#teams table"))];
  expect(teams.x).toBeGreaterThan(drivers.x + drivers.width);
  expect(Math.abs(teams.y + teams.height - drivers.y - drivers.height)).toBeLessThanOrEqual(2);
  // A small one: both, with no weekends
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.locator("#teams")).toBeVisible();
  await expect(weekend("drivers", 1, MONACO)).toBeHidden();
});

test("the way into Compare names the driver shown and who he's up against, and opens on them", async ({ page }) => {
  await whole(page);
  const way = page.locator('main a[href^="/compare"]').filter({ visible: true });
  // The season's first against its second
  await expect(way).toHaveAttribute("href", "/compare?season=2026&drivers=max_verstappen,antonelli");
  await name(page, "piastri").click();
  await expect(way).toHaveAccessibleName("Compare Piastri with Antonelli");
  if (width(page) < 1280) await expect(corner(page)).toContainText("Compare Piastri with Antonelli");
  // Under the keys it goes to the pair it said, whoever a mouse goes over
  await over(page, "hamilton");
  await expect(way).toHaveAccessibleName("Compare Hamilton with Antonelli");
  await scale(page).focus();
  while (!(await way.evaluate((el) => el === document.activeElement))) await page.keyboard.press(width(page) < 1280 ? "Tab" : "Shift+Tab");
  const said = width(page) < 1280 ? "Compare Hamilton with Antonelli" : "Compare Piastri with Antonelli";
  await expect(way).toHaveAccessibleName(said);
  await over(page, "russell");
  await expect(way).toHaveAccessibleName(said);
  await page.mouse.move(2, 2);
  await expect(way).toHaveAccessibleName(said);
  await scale(page).focus();
  await expect(way).toHaveAccessibleName("Compare Piastri with Antonelli");
  await way.click();
  await expect(page).toHaveURL(/\/compare\?season=2026&drivers=antonelli,piastri$/);
  await expect(headline(page)).toHaveText(/^Antonelli beat Piastri by \d+\.$/);
  await expect(page).toHaveTitle("Antonelli and Piastri, 2026 · PitWall");
  await page.goBack();
  await expect(page).toHaveURL(/driver=piastri$/);
});

test("the longest two names and ten seasons keep out of each other's way", async ({ page }) => {
  await page.route("**/api/v1/seasons", (route) => route.fulfill({ json: [{ year: 2027, race_count: 24 }, { year: 2026, race_count: 23 }] }));
  await whole(page, "/standings?season=2023&driver=hulkenberg");
  const last = page.getByRole("link", { name: "2027", exact: true });
  const way = page.locator('main a[href^="/compare"]').filter({ visible: true });
  for (const size of width(page) >= 1440 ? [1001, 1200, 1279, 1280, 1440] : width(page) >= 768 ? [760, 1000] : [360, 390]) {
    await page.setViewportSize({ width: size, height: 900 });
    await expect(way).toHaveAccessibleName("Compare Hülkenberg with Verstappen");
    await expect.poll(() => sideways(page), { message: `${size} px` }).toBeLessThanOrEqual(0);
    const [year, words] = [await boxOf(last), await boxOf(way)];
    expect(words.x + words.width, `${size} px`).toBeLessThanOrEqual(size);
    if (size >= 1280) expect(words.x - year.x - year.width, `${size} px`).toBeGreaterThanOrEqual(8);
    if (size <= 1000 || size >= 1280) continue;
    // Beside the headline the driver's corner is only so tall, and lower still in a low window
    for (const height of [900, 700]) {
      await page.setViewportSize({ width: size, height });
      const [box, name, link] = [await boxOf(corner(page)), await boxOf(corner(page).locator('a[href^="/drivers/"] span').last()), await boxOf(way.locator("span"))];
      expect(name.y, `${size} by ${height} px`).toBeGreaterThanOrEqual(box.y);
      expect(link.y + link.height, `${size} by ${height} px`).toBeLessThanOrEqual(box.y + box.height);
      expect(link.x + link.width, `${size} by ${height} px`).toBeLessThanOrEqual(box.x + box.width);
    }
  }
});

test("every control is at least 44 by 44 px, no text is under 13 px (12 on a phone), and nothing runs off the screen", async ({ page }) => {
  await whole(page);
  // This window, and the sizes between it and the next one
  const sizes = width(page) >= 1440 ? [1001, 1100, 1339, 1340, 1440, 1699, 1700, 1910, 2560] : width(page) >= 768 ? [760, 768, 900, 1000] : [360, 390, 430, 600, 759];
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size < 1000 ? 844 : 900 });
    await expect.poll(() => sideways(page), { message: `${size} px scrolls sideways` }).toBeLessThanOrEqual(0);
    const { small, tiny } = await page.locator("body").evaluate((body, least) => {
      const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
      const small = [...body.querySelectorAll("main a, main button, footer a")].filter(shown).flatMap((el) => {
        const { width, height } = el.getBoundingClientRect();
        // Beside the car the names stand closer: a mouse's, and each has the arrow keys and its line too
        const least = el.matches("[data-driver]") && window.innerWidth > 1000 ? 31.9 : 43.9;
        return width >= 43.9 && height >= least ? [] : [`${el.textContent} ${width}x${height}`];
      });
      const tiny = [...body.querySelectorAll("main *, footer, footer *")].filter((el) => shown(el) && !el.closest(".sr-only")).flatMap((el) => {
        const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
        const size = parseFloat(getComputedStyle(el).fontSize);
        return own && !el.closest("svg") && size < least ? [`${el.textContent} ${size}`] : [];
      });
      return { small, tiny };
    }, size < 768 ? 12 : 13);
    expect(small, `${size} px`).toEqual([]);
    expect(tiny, `${size} px`).toEqual([]);
    // The season's tag has its slanted ends clear of its digits
    const room = await page.getByRole("navigation", { name: "Seasons" }).locator('[aria-current="page"] > span').evaluate((plate) => {
      const words = document.createRange();
      words.selectNodeContents(plate);
      return plate.getBoundingClientRect().width - words.getBoundingClientRect().width;
    });
    expect(room, `${size} px`).toBeGreaterThanOrEqual(9);
    // The headline is inside the page, and the driver's corner clear of it
    const h = await boxOf(headline(page));
    expect(h.x + h.width, `${size} px`).toBeLessThanOrEqual(size);
    // The corner has room for all its words, a long sentence too
    await name(page, "russell").click();
    expect(await corner(page).evaluate((el) => el.scrollHeight - el.clientHeight), `${size} px`).toBeLessThanOrEqual(1);
    if (size > 1000) expect(h.x + (await headline(page).evaluate((el) => el.scrollWidth)), `${size} px`).toBeLessThanOrEqual((await boxOf(corner(page))).x + 1);
  }
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the air is drawn in once a season, and a hand cuts it short", async ({ page }) => {
    const drawing = car(page).locator('path[class*="animate-map-draw"]').first();
    await page.goto("/standings?season=2021");
    await expect(drawing).toBeAttached();
    await expect(drawing).not.toBeAttached({ timeout: 6_000 });
    await page.getByRole("link", { name: "2020", exact: true }).click();
    await expect(drawing).toBeAttached();
    await scale(page).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(drawing).not.toBeAttached({ timeout: 500 });
  });

  test("the wheels never look as if they roll back while the season runs on", async ({ page }) => {
    // On the page's clock, a frame every 16 ms however busy the machine is
    await page.clock.install();
    await whole(page);
    await page.clock.pauseAt(new Date(Date.now() + 60_000));
    await scale(page).focus();
    await page.keyboard.press("Home");
    await page.clock.runFor(700);
    // Every frame's turn as a hand pulls the scale from the first race to the last
    await page.evaluate(() => {
      const el = document.querySelector('[data-s="front"]') as SVGGraphicsElement;
      const turns: number[] = [];
      Object.assign(window, { turns });
      let last: number | null = null;
      const read = () => {
        const { a, b } = el.getScreenCTM() as DOMMatrix;
        const now = (Math.atan2(b, a) * 180) / Math.PI;
        if (last !== null) turns.push(((((now - last) % 360) + 540) % 360) - 180);
        last = now;
        requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    });
    const [from, to] = [await notch(page, 0), await notch(page, 22)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const read = () => page.evaluate(() => (window as unknown as { turns: number[] }).turns);
    const sum = (turns: number[]) => turns.reduce((all, turn) => all + turn, 0);
    // They turn under the hand, not once it stops: a move in every frame
    for (let k = 1; k <= 40; k++) {
      await page.mouse.move(from.x + ((to.x - from.x) * k) / 40, to.y);
      await page.clock.runFor(16);
    }
    expect(sum(await read())).toBeGreaterThan(90);
    await page.mouse.up();
    await expect(scale(page)).toHaveAttribute("aria-valuenow", "23");
    await page.clock.runFor(700);
    const turns = await read();
    expect(Math.min(...turns)).toBeGreaterThanOrEqual(-0.01);
    expect(sum(turns)).toBeGreaterThan(120);
  });
});
