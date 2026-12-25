import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

// The race page's flag: it opens on the race's story, worked out from its lap file, and a pointer, a finger or the arrow
// keys drive the car through the laps, with the lap in words under the headline. This suite runs with "reduce motion"
// on, so the flag is drawn at once; one block turns motion on for the opening. Monza 2026 (race 186), won from 19th.

let errors: string[] = [];
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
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
const flag = (page: Page) => page.locator("#flag");
/** The line under the headline */
const line = (page: Page) => headline(page).locator("xpath=following-sibling::p[1]");

async function monza(page: Page) {
  await page.goto("/races/186");
  await expect(headline(page)).toContainText("Antonelli wins from 19th.");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
}

test("the page opens on the race's story, drawn at once with reduced motion", async ({ page }) => {
  await monza(page);
  await expect(line(page)).toHaveText("Past Russell on lap 50, and 3.857 seconds clear at the flag.");
  await expect(flag(page)).toHaveRole("slider");
  await expect(flag(page)).toHaveAccessibleName("Antonelli's race, lap by lap");
  await expect(flag(page)).toHaveAttribute("aria-valuetext", "Lap 53 of 53. Antonelli was 1st.");
  await expect(flag(page)).not.toHaveClass(/entering|exploring/);
});

test("a race led on every lap opens on the gap to second", async ({ page }) => {
  await page.goto("/races/190");
  await expect(headline(page)).toContainText("Verstappen leads every lap.");
  await expect(line(page)).toHaveText("All 62 laps from pole, with Leclerc 7.335 seconds back at the flag.");
  await expect(flag(page)).toHaveAccessibleName("The time between Verstappen and Leclerc, lap by lap");
});

// Singapore's split is too thin for names on a phone, and Abu Dhabi's has room for them at every width
for (const { race, id, names } of [
  { race: "Singapore", id: 190, names: ["Verstappen", "Leclerc"] },
  { race: "Abu Dhabi", id: 1388, names: ["Verstappen", "Piastri"] },
]) {
  test(`both cars on ${race}'s split flag are named, clear of everything on it`, async ({ page }) => {
    // The saved races-1388.json is from before the race: this is the race once it was run
    const run = path.join(test.info().project.testDir, "fixtures/api/races-1388-run.json");
    await page.route("**/api/v1/races/1388", (route) => route.fulfill({ path: run }));
    const own = page.viewportSize()!;
    for (const size of [own, { ...own, height: 664 }, { ...own, height: 1024 }, ...(own.width < 760 ? [{ width: 360, height: 780 }] : [])]) {
      await page.setViewportSize(size);
      await page.goto(`/races/${id}`);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const at = `${size.width}x${size.height}`;
      for (const [i, name] of names.entries()) {
        const part = flag(page).locator(`[data-f=name-${"ab"[i]}]`);
        await expect(part, at).toHaveText(name);
        await expect(part, at).toBeVisible();
      }
      const meets = await flag(page).evaluate((star) => {
        const shown = [...star.querySelectorAll<HTMLElement>("[data-f]:not(canvas):not([hidden]), [data-f=left] > *, [data-f=right] > *")]
          .filter((el) => !["left", "right"].includes(el.dataset.f ?? "") && el.getClientRects().length > 0)
          .map((el) => ({ what: el.dataset.f ?? "", box: el.getBoundingClientRect() }));
        const own = star.getBoundingClientRect();
        return shown
          .filter((el) => el.what === "name-a" || el.what === "name-b")
          .flatMap((name) => [
            ...shown
              .filter(({ what, box }) => what !== name.what && box.left < name.box.right && box.right > name.box.left && box.top < name.box.bottom && box.bottom > name.box.top)
              .map(({ what }) => `${name.what} meets ${what}`),
            ...(name.box.left < own.left || name.box.right > own.right || name.box.bottom > own.bottom ? [`${name.what} leaves the flag`] : []),
          ]);
      });
      expect(meets, at).toEqual([]);
    }
  });
}

test("the arrow keys drive the car a lap at a time, and the lap is told in words", async ({ page }) => {
  await monza(page);
  await flag(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "52");
  await page.keyboard.press("PageDown");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "47");
  await page.keyboard.press("Home");
  await expect(flag(page)).toHaveAttribute("aria-valuetext", "Start. Antonelli was 19th.");
  await expect(line(page)).toHaveText("Antonelli started 19th. Gasly started first.");
  await page.keyboard.press("End");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
});

test("a start from the pit lane is told as one, with no place on the grid", async ({ page }) => {
  const laps = JSON.parse(await readFile(path.join(test.info().project.testDir, "../public/replays/2026/13.json"), "utf8"));
  const drivers = laps.drivers.map((d: { code: string }) => (d.code === "ANT" ? { ...d, grid: 0 } : d));
  await page.route("**/replays/2026/13.json", (route) => route.fulfill({ json: { ...laps, drivers } }));
  await page.goto("/races/186");
  await expect(headline(page)).toContainText("Antonelli wins from the pit lane.");
  await expect(page.locator("[data-f=left]")).toHaveText("PitStart");
  await flag(page).focus();
  await page.keyboard.press("Home");
  await expect(flag(page)).toHaveAttribute("aria-valuetext", "Start. Antonelli was in the pit lane.");
  await expect(line(page)).toHaveText("Antonelli started from the pit lane. Gasly started first.");
});

test("a race of one lap is drawn from the grid to the flag, with no gap to follow", async ({ page }, info) => {
  // Belgium 2021, stopped for good after a few laps behind the safety car
  const root = info.project.testDir;
  const laps = JSON.parse(await readFile(path.join(root, "../public/replays/2021/12.json"), "utf8"));
  const saved = JSON.parse(await readFile(path.join(root, "fixtures/api/races-186.json"), "utf8"));
  type Driver = { code: string; last: string; pos: number; grid: number; status: string; laps: number; team: string; teamId: string; raceTime: number };
  const results = laps.drivers.map((d: Driver, i: number) => ({
    ...saved.results[0],
    driver: { ...saved.results[0].driver, id: i, ref: d.code, forename: "", surname: d.last, code: d.code },
    constructor: { ...saved.results[0].constructor, ref: d.teamId, name: d.team },
    grid: d.grid, position: d.pos, position_text: `${d.pos}`, laps: d.laps, status: d.status, time_millis: Math.round(d.raceTime * 1000),
  }));
  await page.route("**/api/v1/races/186", (route) => route.fulfill({ json: { ...saved, season: 2021, round: 12, name: laps.race, date: laps.date, local_date: laps.date, results } }));
  await page.goto("/races/186");
  await expect(headline(page)).toContainText("Verstappen wins from pole.");
  await expect(line(page)).toHaveText("Only one lap counted, with Russell 1.995 seconds back.");
  await expect(flag(page)).toHaveAttribute("aria-valuetext", "Lap 1 of 1. Verstappen was 1st.");
  await flag(page).focus();
  await page.keyboard.press("Home");
  await expect(line(page)).toHaveText("Verstappen started first.");
});

test("a stoppage reads as a red flag and then a restart, and one that ended the race never as a restart", async ({ page }) => {
  // Monza was stopped on lap 3; here it's also stopped for good a lap after the last one that counts
  const file = path.join(test.info().project.testDir, "../public/replays/2026/13.json");
  const laps = JSON.parse(await readFile(file, "utf8"));
  const end = laps.rc.findIndex((e: { kind: string }) => e.kind === "chequered");
  const { t } = laps.rc[end];
  const rc = [...laps.rc.slice(0, end), { kind: "red", lap: 54, t: t + 60, msg: "" }, { ...laps.rc[end], t: t + 900 }];
  await page.route("**/replays/2026/13.json", (route) => route.fulfill({ json: { ...laps, rc } }));
  await monza(page);
  await flag(page).focus();
  const says = (words: RegExp) => expect(flag(page)).toHaveAttribute("aria-valuetext", words);
  await says(/^Lap 53 of 53\..* Red flag\.$/);
  await page.keyboard.press("Home");
  for (const word of [/^Start/, /^Lap 1 /, /^Lap 2 /, /^Lap 3 of 53\..* Red flag\.$/, /^Lap 4 of 53\..* Red flag\.$/, /^Lap 5 of 53\..* Restart\.$/]) {
    await says(word);
    await page.keyboard.press("ArrowRight");
  }
});

test("the car goes where the pointer is", async ({ page }) => {
  await monza(page);
  const box = (await flag(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await expect(flag(page)).toHaveClass(/exploring/);
  // Half-way across the flag is half-way through the race
  const lap = Number(await flag(page).getAttribute("aria-valuenow"));
  expect(Math.abs(lap - 26.5)).toBeLessThanOrEqual(1);
  await expect(line(page)).toContainText("Antonelli");
  // Drawn on the next frame, which a busy machine can hold back
  const off = async () => {
    const car = (await flag(page).locator('[data-f="car"]').boundingBox())!;
    return Math.abs(car.x + car.width / 2 - (box.x + box.width / 2));
  };
  await expect.poll(off, { timeout: 2000 }).toBeLessThan(3);
});

/** A finger on the flag: down, a move and up, as the browser reports them. */
const swipe = (el: Locator, dx: number, dy: number) =>
  el.evaluate(
    (node, [x, y]) => {
      const b = node.getBoundingClientRect();
      const from = { x: b.left + b.width * 0.7, y: b.top + b.height / 2 };
      const send = (type: string, cx: number, cy: number) =>
        node.dispatchEvent(
          new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: cx, clientY: cy, bubbles: true }),
        );
      send("pointerdown", from.x, from.y);
      send("pointermove", from.x + x / 2, from.y + y / 2);
      send("pointermove", from.x + x, from.y + y);
      send("pointerup", from.x + x, from.y + y);
    },
    [dx, dy] as const,
  );

test("a finger drives the car sideways, and leaves it alone when it scrolls the page", async ({ page }) => {
  await monza(page);
  await swipe(flag(page), 2, 60);
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
  await swipe(flag(page), -80, 4);
  await expect(flag(page)).toHaveClass(/exploring/);
  expect(Number(await flag(page).getAttribute("aria-valuenow"))).toBeLessThan(53);
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the flag unrolls once, and rests at the finish", async ({ page }) => {
    await page.goto("/races/186");
    await expect(flag(page)).toHaveClass(/entering/);
    await expect(flag(page)).not.toHaveClass(/entering/, { timeout: 5_000 });
    await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
  });
});

for (const [from, list, link] of [
  ["the races page", "/races", '#list a[href="/races/186"]'],
  ["a driver's page", "/drivers/antonelli", 'a[href="/races/186"]'],
] as const)
  test(`a race opened from ${from} starts at the top, on its flag`, async ({ page }) => {
    // The API takes its time, as it does on the site: the page is short until it answers
    await page.route("**/api/v1/races/186", async (route) => {
      await new Promise((done) => setTimeout(done, 400));
      await route.fallback();
    });
    await page.goto(list);
    const race = page.locator(link).first();
    await race.scrollIntoViewIfNeeded();
    // Far enough down that staying there would show the full result
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
    await race.click();
    await expect(headline(page)).toContainText("Antonelli wins from 19th.");
    await expect(page.getByRole("table", { name: "Full result" })).toBeAttached();
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(flag(page)).toBeInViewport({ ratio: 0.5 });
  });

test("going back to a race returns to where it was left", async ({ page }) => {
  await monza(page);
  await page.getByRole("link", { name: "Fernando Alonso" }).scrollIntoViewIfNeeded();
  const left = await page.evaluate(() => scrollY);
  expect(left).toBeGreaterThan(100);
  await page.getByRole("link", { name: "George Russell" }).click();
  await page.waitForURL("**/drivers/russell");
  await page.goBack();
  await expect(headline(page)).toContainText("Antonelli wins from 19th.");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
});
