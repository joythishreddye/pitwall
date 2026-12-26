import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import { getCircuitMeta } from "../lib/constants/circuits";
import type { RaceLine } from "../lib/races/lines";
import type { RaceCalendarItem } from "../lib/schemas/races";

// The Races page: a season as one line that loops at every change of leader, then its races in a list. A mouse, a finger
// or the arrow keys drive the leader's car along it. This suite runs with "reduce motion" on, so the line is there at
// once; one block turns motion on for the opening. The saved 2026 list is from before its last two races; every other
// season is whole.

const AFTER = new Date("2026-12-12T18:00:00Z");
const PART_WAY = new Date("2026-11-25T18:00:00Z");
const MONZA = 12; // its place on the line; race 186, won from 19th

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
const won = (page: Page) => page.locator("#top section").first().getByRole("heading", { level: 2 });
const onLine = (page: Page, race: number) => page.locator(`[data-race="${race}"]`);
const rows = (page: Page) => page.locator("#list li a");
const api = (file: string) => path.join(test.info().project.testDir, "fixtures/api", file);
const saved = async (file: string) => JSON.parse(await readFile(api(file), "utf8")) as RaceCalendarItem[];

/** 2026 with all its races run */
async function whole(page: Page) {
  await page.clock.setFixedTime(AFTER);
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ path: api("seasons-2026-races-final.json") }));
  await page.goto("/races");
  await expect(headline(page)).toHaveText("23 races. 87 lead changes.");
}

/** Puts the mouse on a race's part of the line, so far across and down it. */
async function over(page: Page, race: number, across = 0.5, down = 0.45) {
  const box = await onLine(page, race).boundingBox();
  if (!box) throw new Error(`race ${race} has no place on the line`);
  await page.mouse.move(box.x + box.width * across, box.y + box.height * down);
}

/** How much of a layer is drawn in a colour (the ink and the threads are nearly grey) */
const coloured = (page: Page) =>
  page.locator('canvas[data-s="ink"]').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const { data } = (canvas.getContext("2d") as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 60) n++;
    return n;
  });

test("a season opens on what its line says, with every winner in the list", async ({ page }) => {
  await whole(page);
  await expect(page.getByText(/^One loop means one lead change\. Antonelli won 10, the most\./)).toBeVisible();
  await expect(page.locator("[data-race]")).toHaveCount(23);
  await expect(rows(page)).toHaveCount(23);
  const monza = rows(page).nth(MONZA);
  for (const text of ["13", "Sep 6", "Italian Grand Prix", "Monza, Italy", "Andrea Kimi Antonelli", "Mercedes", "19th", "3.857 s"]) {
    await expect(monza).toContainText(text);
  }
  await expect(monza).toHaveAccessibleName("Round 13. Italian Grand Prix, Monza, Italy, Sep 6. Won by Andrea Kimi Antonelli, Mercedes, from 19th, by 3.857 seconds.");
  // The line's names are what a screen reader hears of each race
  await expect(onLine(page, MONZA)).toHaveAccessibleName(/^Round 13\. Italian Grand Prix.* Antonelli won from 19th\. .* Antonelli led laps? \d+/);
});

for (const season of [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]) {
  test(`${season} comes whole: every race on the line and in the list, with its track, winner and margin`, async ({ page }) => {
    const races = await saved(`seasons-${season}-races.json`);
    const lines = (await (await page.request.get(`/races/lines/${season}`)).json()) as RaceLine[];
    const changes = lines.reduce((n, l) => n + l.led.length - 1, 0);
    await page.goto(`/races?season=${season}`);
    await expect(headline(page)).toHaveText(`${races.length} races. ${changes} lead changes.`);
    await expect(page.getByRole("link", { name: String(season), exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("[data-race]")).toHaveCount(races.length);
    // Each name on the line, whole, and none over its neighbour
    const names = await page.locator("[data-race] > span").evaluateAll((all) =>
      all.map((el) => {
        const { left, right, top } = el.getBoundingClientRect();
        return { left, right, top, text: el.textContent ?? "" };
      }),
    );
    for (const a of names) {
      expect(a.text).not.toMatch(/…|^\d*$/);
      for (const b of names) {
        if (a !== b && Math.abs(a.top - b.top) < 5 && a.left < b.left) expect(a.right, `${a.text} runs into ${b.text}`).toBeLessThanOrEqual(b.left);
      }
    }
    const list = await rows(page).evaluateAll((all) =>
      all.map((row) => ({ text: row.textContent ?? "", track: row.querySelector('svg:not([viewBox="0 0 172 68"]) path')?.getAttribute("d") ?? "", colour: row.querySelector<SVGElement>('svg[viewBox="0 0 172 68"]')?.style.getPropertyValue("--paint") ?? "" })),
    );
    expect(list).toHaveLength(races.length);
    races.forEach((race, i) => {
      expect(list[i].text).toContain(race.name);
      expect(list[i].text).toContain(race.winner?.surname);
      expect(list[i].text, `${race.name}'s margin`).toMatch(/\d\.\d{3} s/);
      expect(getCircuitMeta(race.circuit.name), race.circuit.name).toBeDefined();
      expect(list[i].track, `${race.name}'s track`).toMatch(/^m/i);
      expect(list[i].colour, `${race.winner?.constructor_name}'s colour`).toMatch(/^#/);
    });
  });
}

test("a season is one click away, and the browser's back brings the last one", async ({ page }) => {
  await whole(page);
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(page).toHaveURL(/\/races\?season=2021$/);
  await expect(headline(page)).toHaveText(/^22 races\. \d+ lead changes\.$/);
  await expect(page.getByRole("heading", { name: "2021 race list" })).toBeAttached();
  await page.goBack();
  await expect(headline(page)).toHaveText("23 races. 87 lead changes.");

  // By the keyboard the focus stays on the season pressed, and no race of the last one is left under the words
  await onLine(page, 3).focus();
  const link = page.getByRole("link", { name: "2020", exact: true });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(headline(page)).toHaveText(/^17 races\. \d+ lead changes\.$/);
  await expect(link).toBeFocused();
});

test("a mouse on the line tells the race and the lap under it, in the leaders' colours", async ({ page }) => {
  // A hand crosses many races, and none of their pages is asked for on the way
  const asked: string[] = [];
  page.on("request", (r) => {
    if (/\/races\/\d+/.test(r.url())) asked.push(r.url());
  });
  await whole(page);
  expect(await coloured(page)).toBe(0);
  await over(page, MONZA, 0.3);
  await expect(won(page)).toHaveText("Antonelli won from 19th.");
  await expect(headline(page)).toBeHidden();
  const link = page.getByRole("link", { name: "Open the 2026 Italian Grand Prix" });
  await expect(link).toContainText("Round 13 · Monza · Sep 6");
  await expect(link).toContainText(/On lap \d+ of 53, ?\w+ was in front\./);
  // The colours stay as the hand moves on within the race
  const first = await coloured(page);
  expect(first).toBeGreaterThan(100);
  await over(page, MONZA, 0.6);
  await over(page, MONZA, 0.62);
  await expect.poll(() => coloured(page)).toBe(first);
  await expect(page.locator('[data-s="car"]')).toBeVisible();

  // The words can be reached without losing the race, and anywhere else the season comes back
  await link.hover();
  await expect(won(page)).toHaveText("Antonelli won from 19th.");
  await page.mouse.move(5, 5);
  await expect(headline(page)).toBeVisible();
  await expect(page.locator('[data-s="car"]')).toBeHidden();
  expect(await coloured(page)).toBe(0);
  expect(asked).toEqual([]);
});

test("a race under the mouse keeps its leaders' colours when the window changes, and is let go when new results come", async ({ page, context }) => {
  // The last race is run, and its result isn't in
  const final = await saved("seasons-2026-races-final.json");
  let races = final.map((race, i) => (i === 22 ? { ...race, winner: null } : race));
  await page.clock.setFixedTime(new Date("2026-12-06T16:00:00Z"));
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ json: races }));
  await page.goto("/races");
  await expect(headline(page)).toHaveText("23 races run, 1 result to come.");
  await onLine(page, MONZA).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expect(onLine(page, MONZA)).toHaveAttribute("data-hot");
  const before = await coloured(page);
  expect(before).toBeGreaterThan(100);

  const { width = 0, height = 0 } = page.viewportSize() ?? {};
  await page.setViewportSize({ width: width - 20, height });
  await expect.poll(() => page.locator('[data-s="ink"]').evaluate((el) => el.clientWidth)).toBeLessThan(width);
  await expect.poll(() => coloured(page)).toBeGreaterThan(before / 2);
  await expect(page.locator('[data-s="car"]')).toBeVisible();

  // The connection comes back an hour later, with the last result
  races = final;
  await page.clock.setFixedTime(new Date("2026-12-06T17:00:00Z"));
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(headline(page)).toHaveText("23 races. 87 lead changes.");
  await expect(page.locator('[data-s="car"]')).toBeHidden();
  await expect(page.locator("[data-race][data-hot]")).toHaveCount(0);
  expect(await coloured(page)).toBe(0);
});

test("every lap of a race is under the mouse, from its first to its last", async ({ page }) => {
  await whole(page);
  const box = await onLine(page, MONZA).boundingBox();
  if (!box) throw new Error("no Monza");
  const lap = page.getByText(/^On lap \d+ of 53,$/);
  const seen: number[] = [];
  // On a row that runs right to left, its first lap is at the right
  const back = (await onLine(page, MONZA).getAttribute("data-back")) !== null;
  for (let along = 0.5; along < box.width; along += box.width / 60) {
    await page.mouse.move(back ? box.x + box.width - along : box.x + along, box.y + box.height * 0.4);
    seen.push(Number(/lap (\d+)/.exec((await lap.textContent()) ?? "")?.[1]));
  }
  expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  expect(seen[0]).toBeLessThanOrEqual(2);
  expect(seen[seen.length - 1]).toBeGreaterThanOrEqual(52);
});

test("a click opens the race, on its flag; a slide along the line doesn't", async ({ page }) => {
  await whole(page);
  await over(page, MONZA, 0.8);
  await page.mouse.down();
  await over(page, MONZA, 0.3);
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(/\/races$/);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page).toHaveURL(/\/races\/186$/);
  await expect(headline(page)).toContainText("Antonelli wins from 19th.");
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("the arrow keys go from race to race and lap to lap, and Enter opens one", async ({ page }) => {
  await whole(page);
  // One stop for Tab: the races share it
  await expect(page.locator('[data-race][tabindex="0"]')).toHaveCount(1);
  await onLine(page, 0).focus();
  await expect(won(page)).toHaveText("Russell won from pole.");
  await page.keyboard.press("End");
  await expect(onLine(page, 22)).toBeFocused();
  await page.keyboard.press("Home");
  for (let i = 0; i < MONZA; i++) await page.keyboard.press("ArrowRight");
  await expect(onLine(page, MONZA)).toBeFocused();
  await expect(won(page)).toHaveText("Antonelli won from 19th.");
  await expect(page.getByText("On lap 53 of 53,")).toBeVisible();
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(page.getByText("On lap 51 of 53,")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Lap 51. Antonelli was in front.");
  await page.keyboard.press("ArrowUp");
  await expect(onLine(page, MONZA)).not.toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(onLine(page, MONZA)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(headline(page)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/races\/186$/);
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true });

  test("a tap shows a race, a tap on another moves to it, and a second tap opens it", async ({ page }) => {
    await whole(page);
    const tap = async (race: number) => {
      const box = await onLine(page, race).boundingBox();
      if (!box) throw new Error(`race ${race} has no place on the line`);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    };
    await tap(0);
    await expect(won(page)).toHaveText("Russell won from pole.");
    await tap(MONZA);
    await expect(won(page)).toHaveText("Antonelli won from 19th.");
    await page.waitForTimeout(200);
    await expect(page).toHaveURL(/\/races$/);
    await tap(MONZA);
    await expect(page).toHaveURL(/\/races\/186$/);
  });
});

test("part-way through a season: what's run, what's next, and nothing drawn before its time", async ({ page }) => {
  await page.clock.setFixedTime(PART_WAY);
  await page.goto("/races");
  await expect(headline(page)).toHaveText("21 races run, 2 to go.");
  await expect(page.getByText(/ Antonelli won 9, the most\. Next: Qatar, Nov 29\. /)).toBeVisible();
  await expect(rows(page).nth(21)).toHaveAccessibleName("Round 22. Qatar Grand Prix, Lusail, Qatar, Nov 29. Not run yet.");
  await onLine(page, 21).focus();
  await expect(won(page)).toHaveText("Lusail, Nov 29.");
  await expect(page.getByText("Lights out in 3 days and 22 hours, on Sunday", { exact: false })).toBeVisible();
  await expect(page.locator('[data-s="car"]')).toBeHidden();
  await onLine(page, 22).focus();
  await expect(page.getByText("Still to come. Its part of the line is drawn after the finish.")).toBeVisible();
});

test("a season not begun, and a race run whose result or laps aren't in", async ({ page }) => {
  const races = await saved("seasons-2026-races-final.json");
  let answer: RaceCalendarItem[] = races.map((race) => ({ ...race, winner: null }));
  await page.route("**/api/v1/seasons/2026/races", (route) => route.fulfill({ json: answer }));
  await page.clock.setFixedTime(new Date("2026-01-20T18:00:00Z"));
  await page.goto("/races");
  await expect(headline(page)).toHaveText("23 races to come.");
  await expect(page.getByText("First: Australia, Mar 8. The line is inked in as they're run.")).toBeVisible();

  answer = races.map((race, i) => (i === 22 ? { ...race, winner: null } : race));
  await page.route("**/races/lines/2026", async (route) => {
    const lines = (await (await route.fetch()).json()) as RaceLine[];
    await route.fulfill({ json: lines.filter((line) => line.round !== 22) });
  });
  await page.clock.setFixedTime(new Date("2026-12-06T16:00:00Z"));
  await page.goto("/races");
  await expect(headline(page)).toHaveText("23 races run, 1 result to come.");
  await expect(rows(page).nth(22)).toContainText("The result isn't in yet");
  await expect(rows(page).nth(21)).toContainText("Not in yet");
  await onLine(page, 21).focus();
  await expect(page.getByText("Its laps aren't in yet, so the line runs straight through.")).toBeVisible();
  await expect(page.locator('[data-s="car"]')).toBeHidden();
});

test("races that don't load say so, and load on another try", async ({ page }) => {
  failedOnPurpose = /\/api\/v1\/seasons\/2026\/races/;
  let down = true;
  await page.route("**/api/v1/seasons/2026/races", (route) => (down ? route.fulfill({ status: 503, json: { detail: "busy" } }) : route.continue()));
  await page.clock.setFixedTime(PART_WAY);
  await page.goto("/races");
  await expect(headline(page)).toHaveText("Couldn't load the races.");
  await expect(rows(page)).toHaveCount(0);
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(headline(page)).toHaveText("21 races run, 2 to go.");
  await expect(rows(page)).toHaveCount(23);
});

test("laps that don't load leave the races and the list, and load on another try", async ({ page }) => {
  failedOnPurpose = /\/races\/lines\//;
  let down = true;
  await page.route("**/races/lines/2021", (route) => (down ? route.fulfill({ status: 500, body: "" }) : route.continue()));
  await page.goto("/races?season=2021");
  await expect(headline(page)).toHaveText("22 races.");
  await expect(page.getByText(/^How the lead changed didn't load\./)).toBeVisible();
  await expect(rows(page).first()).toContainText("Hamilton");
  await expect(rows(page).first()).toContainText("Didn't load");

  // Another try that fails too leaves the line as it was: each name on its own part, and each part leading to its race
  const names = () => page.locator("[data-race] > span").evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().x) + Math.round(el.getBoundingClientRect().y) * 10_000));
  const before = await names();
  const again = page.waitForResponse("**/races/lines/2021");
  await page.getByRole("button", { name: "Try again" }).click();
  await again;
  await expect(page.getByText(/^How the lead changed didn't load\./)).toBeVisible();
  await expect.poll(names).toEqual(before);
  expect(new Set(before).size).toBe(22);

  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(headline(page)).toHaveText(/^22 races\. \d+ lead changes\.$/);
  await expect(rows(page).first()).toContainText(/\d\.\d{3} s/);
});

test("a season nobody has says so, and leads back to this one", async ({ page }) => {
  failedOnPurpose = /\/api\/v1\/seasons\/2031\/races/;
  await page.clock.setFixedTime(PART_WAY);
  await page.goto("/races?season=2031");
  await expect(headline(page)).toHaveText("No races for 2031.");
  await page.getByRole("link", { name: "See the 2026 season" }).click();
  await expect(headline(page)).toHaveText("21 races run, 2 to go.");
  // An address that isn't a season opens on this one
  await page.goto("/races?season=last");
  await expect(headline(page)).toHaveText("21 races run, 2 to go.");
});

test("a season picked offline says it didn't load, and comes once the connection is back", async ({ page, context }) => {
  failedOnPurpose = /./;
  await whole(page);
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.getByRole("link", { name: "2021", exact: true }).click();
  await expect(headline(page)).toHaveText("Couldn't load the races.");
  await context.setOffline(false);
  await expect(headline(page)).toHaveText(/^22 races\. \d+ lead changes\.$/);
});

test("it says it's loading, but not at once", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/v1/seasons/2021/races", async (route: Route) => {
    await held;
    await route.continue();
  });
  await page.goto("/races?season=2021");
  await expect(page.getByText("Loading the season…")).toBeVisible();
  release();
  await expect(headline(page)).toHaveText(/^22 races\./);
});

test("every control is at least 44 by 44 px, no text is under 13 px (12 on a phone), and nothing runs off the screen", async ({ page }) => {
  await whole(page);
  await over(page, MONZA);
  const phone = (page.viewportSize()?.width ?? 0) <= 760;
  // The page and its credit; the top bar is the whole site's
  const { small, tiny } = await page.locator("body").evaluate((body, least) => {
    const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
    const small = [...body.querySelectorAll("main a, main button, footer a")].filter(shown).flatMap((el) => {
      const { width, height } = el.getBoundingClientRect();
      return width >= 44 && height >= 44 ? [] : [`${el.textContent} ${width}x${height}`];
    });
    const tiny = [...body.querySelectorAll("main *, footer, footer *")].filter((el) => shown(el) && !el.closest(".sr-only")).flatMap((el) => {
      const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      const size = parseFloat(getComputedStyle(el).fontSize);
      return own && size < least ? [`${el.textContent} ${size}`] : [];
    });
    return { small, tiny };
  }, phone ? 12 : 13);
  expect(small).toEqual([]);
  expect(tiny).toEqual([]);
  // Each race's headline is on one line, inside the page's gutters
  for (const race of [0, 5, 14, 22]) {
    await over(page, race);
    const fits = await won(page).evaluate((h) => h.scrollWidth <= h.clientWidth + 1 && h.getBoundingClientRect().height < parseFloat(getComputedStyle(h).fontSize) * 1.2);
    expect(fits, `race ${race}'s headline`).toBe(true);
  }
});

test("a hand on its way over the line never has the page laid out to find it", async ({ page }) => {
  await whole(page);
  await over(page, MONZA);
  const reads = await page.evaluateHandle(() => {
    const count = { n: 0 };
    const read = Element.prototype.getBoundingClientRect;
    // Only the page's own parts: the scroll library reads the body once as it starts, which can come after this
    Element.prototype.getBoundingClientRect = function () {
      if (this.closest("main")) count.n++;
      return read.call(this);
    };
    return count;
  });
  const { width = 0, height = 0 } = page.viewportSize() ?? {};
  const stage = await onLine(page, MONZA).boundingBox();
  if (!stage) throw new Error("no Monza");
  const y = Math.min(height - 10, stage.y + stage.height / 2);
  for (let i = 0; i <= 20; i++) await page.mouse.move(width * (0.15 + 0.035 * i), y);
  await expect(page.locator("[data-race][data-hot]")).toHaveCount(1);
  expect(await reads.evaluate((count) => count.n)).toBe(0);

  // And it's still on the line after a scroll
  await page.mouse.wheel(0, 60);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(60);
  await over(page, MONZA);
  await expect(onLine(page, MONZA)).toHaveAttribute("data-hot");
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the line is inked in once, and a hand cuts it short", async ({ page }) => {
    await page.goto("/races?season=2021");
    const line = page.locator("[data-drawing]");
    await expect(line).toBeAttached();
    await expect(headline(page)).toHaveText(/^22 races\./);
    await expect(line).not.toBeAttached({ timeout: 8_000 });
    await page.getByRole("link", { name: "2020", exact: true }).click();
    await expect(line).toBeAttached();
    await over(page, 2);
    await expect(line).not.toBeAttached({ timeout: 500 });
  });
});
