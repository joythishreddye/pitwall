import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

// The race page's full result at every width: 22 rows in the official order, each driver's name in full, the winner's
// race time with its hours, and nothing wider than the screen; every car's line beside them, driven by the arrow keys.
// The three projects run 1440, 768 and 390; the small-phone block adds 360 and 375. Brazil 2026 (race 193) from the
// saved fixture and its lap file.

// Every call the page makes has a saved answer, so the browser logs no errors (a missing fixture is a 404 and an
// error), and nothing reaches the network beyond this machine (as in shell.spec.ts).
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

const table = (page: Page) => page.getByRole("table", { name: "Full result" });
/** The drivers' rows, without the one that names the columns */
const rows = (page: Page) => table(page).locator("[role=row][data-code]");

async function brazil(page: Page) {
  await page.goto("/races/193");
  await expect(rows(page)).toHaveCount(22);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The texts whose box is narrower than the text itself (shown with an ellipsis or cut off), to the sub-pixel:
 * scrollWidth and clientWidth round to whole pixels, a Range over the text doesn't. */
function cutShort(boxes: Locator): Promise<string[]> {
  return boxes.evaluateAll((els) =>
    els
      .filter((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect().width;
        return el.scrollWidth > el.clientWidth || text > el.getBoundingClientRect().width + 0.01;
      })
      .map((el) => el.textContent ?? ""),
  );
}

async function fits(page: Page) {
  await brazil(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await cutShort(rows(page).getByRole("link"))).toEqual([]);
  // a team shows whole beside its name, or not at all where there's no room for it (its line is then below the row's)
  const teams = await rows(page).evaluateAll((els) =>
    els.flatMap((row) => {
      const team = row.querySelector("a + small")!;
      const cell = team.parentElement!.getBoundingClientRect();
      const box = team.getBoundingClientRect();
      const whole = box.right <= cell.right + 0.5 && box.bottom <= cell.bottom + 0.5;
      return box.width === 0 || whole || box.top > cell.bottom + 6 ? [] : [team.textContent];
    }),
  );
  expect(teams).toEqual([]);
  // a row's numbers never run into its name, or past the row
  const spills = await rows(page).evaluateAll((els) =>
    els.flatMap((row) => {
      const edge = row.getBoundingClientRect();
      const name = row.querySelector("a")!.getBoundingClientRect();
      return [...row.querySelectorAll("[role=cell]")]
        .filter((cell) => cell.getClientRects().length > 0 && getComputedStyle(cell).position !== "absolute")
        .flatMap((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          // words for a screen reader only take no room on screen, but a Range counts them at full length
          const unseen = cell.querySelector(".sr-only");
          if (unseen) range.setEndBefore(unseen);
          const text = range.getBoundingClientRect();
          const past = text.right > edge.right + 1 || text.left < edge.left - 1;
          const over = !cell.querySelector("a") && text.left < name.right && text.right > name.left && text.top < name.bottom && text.bottom > name.top;
          return past || over ? [`${row.getAttribute("data-code")}: ${cell.textContent}`] : [];
        });
    }),
  );
  expect(spills).toEqual([]);
}

test("the full result fits the screen, with every driver's name in full", async ({ page }) => {
  await fits(page);
});

test("the rows are the official result, each name a link to the driver", async ({ page }) => {
  await brazil(page);
  const first = rows(page).first();
  await expect(first.getByRole("cell").first()).toHaveText("1");
  await expect(first).toContainText("1:35:23.504");
  await expect(first.getByRole("link", { name: "Lando Norris" })).toHaveAttribute("href", "/drivers/norris");
  // from the back of the grid to second, 14.602 seconds behind
  await expect(rows(page).nth(1)).toContainText("Max Verstappen");
  await expect(rows(page).nth(1)).toContainText("+14.602");
  // out, and never started: no place, and what happened where the time would be
  await expect(rows(page).nth(20)).toContainText(/^Out/);
  await expect(rows(page).nth(20)).toContainText("Retired");
  await expect(rows(page).nth(21)).toContainText(/^DNS/);
  await expect(rows(page).nth(21)).toContainText("Did not start");
  // the race's fastest lap is told once, on the car that set it
  const fastest = rows(page).filter({ hasText: "the race's fastest lap" });
  await expect(fastest).toHaveCount(1);
  await expect(fastest).toContainText("Antonelli");
});

test("the longest reasons a car has no time fit their column at every width", async ({ page }) => {
  // The saved race with its last two cars out for other reasons, the longest that races since 2018 hold. Filled from the
  // file, never fetched: a page route wins over the context's host guard above, so a fetch here could leave the machine
  const file = path.join(test.info().project.testDir, "fixtures/api/races-193.json");
  const saved = JSON.parse(await readFile(file, "utf8"));
  const other = [{ status: "Collision damage", position_text: "R" }, { status: "Disqualified", position_text: "D" }];
  const results = saved.results.map((r: object, i: number) => ({ ...r, ...other[i - saved.results.length + 2] }));
  await page.route("**/api/v1/races/193", (route) => route.fulfill({ json: { ...saved, results } }));
  await brazil(page);
  await expect(rows(page).last()).toContainText(/^DSQ/);
  await expect(rows(page).last()).toContainText("Disqualified");
  const own = page.viewportSize()!.width;
  for (const width of [own, 360, 761, 901, 1121, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // The new width's styles take a few frames to arrive, so this waits for the settled page
    await expect.poll(() => cutShort(rows(page).locator("[role=cell]:nth-child(2)")), { message: `${width} px`, timeout: 3000 }).toEqual([]);
  }
});

test("the arrow keys drive every car, and up and down pick one", async ({ page }) => {
  await brazil(page);
  const lines = page.getByRole("slider", { name: "All the cars, lap by lap" });
  await lines.scrollIntoViewIfNeeded();
  await expect(lines).toHaveAttribute("aria-valuenow", "71");
  await lines.focus();
  await page.keyboard.press("ArrowLeft");
  const lap = Number(await lines.getAttribute("aria-valuenow"));
  expect(lap).toBeGreaterThanOrEqual(70);
  await page.keyboard.press("Home");
  await expect(lines).toHaveAttribute("aria-valuenow", "0");
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).and(page.locator(".lit"))).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(lines).toHaveAttribute("aria-valuenow", "71");
});

test("a winner disqualified since the lap file was made is told so at the flag, and the new winner wins", async ({ page }) => {
  const file = path.join(test.info().project.testDir, "fixtures/api/races-186.json");
  const saved = JSON.parse(await readFile(file, "utf8"));
  const [antonelli, ...rest] = saved.results;
  const gone = { ...antonelli, status: "Disqualified", position_text: "D", time_millis: null, laps: 0, points: 0 };
  const results = [...rest, gone].map((r, i) => ({ ...r, position: i + 1, position_text: r === gone || !/^\d+$/.test(r.position_text) ? r.position_text : String(i + 1) }));
  await page.route("**/api/v1/races/186", (route) => route.fulfill({ json: { ...saved, results } }));
  await page.goto("/races/186");
  await expect(rows(page)).toHaveCount(22);
  await expect(rows(page).last()).toContainText(/^DSQ/);
  const lines = page.getByRole("slider", { name: "All the cars, lap by lap" });
  const tag = page.locator("[data-f=tag]");
  await lines.scrollIntoViewIfNeeded();
  await lines.focus();
  await page.keyboard.press("End");
  await expect(tag).toHaveText(/^Russell\s*1st\s*Winner$/);
  await expect(lines).toHaveAttribute("aria-valuetext", /^Lap 53\. Russell, \S+, \S+ in front\. Russell 1st\.$/);
  // Down to the foot of the result, where the disqualified car is
  for (let i = 0; i < 21; i++) await page.keyboard.press("ArrowDown");
  await expect(tag).toHaveText(/^Antonelli\s*22nd\s*Disqualified$/);
});

test("a start behind an empty grid place is told by the grid, beside its own car", async ({ page }) => {
  // One car starts from the pit lane, so Antonelli's 19th is the 18th line down, as Verstappen's 14th was at Spa in 2022
  const saved = JSON.parse(await readFile(path.join(test.info().project.testDir, "../public/replays/2026/13.json"), "utf8"));
  const drivers = saved.drivers.map((d: { grid: number }) => (d.grid === 5 ? { ...d, grid: 0 } : d));
  const pits = drivers.find((d: { grid: number }) => d.grid === 0);
  await page.route("**/replays/2026/13.json", (route) => route.fulfill({ json: { ...saved, drivers } }));
  await page.goto("/races/186");
  await expect(rows(page)).toHaveCount(22);
  const lines = page.getByRole("slider", { name: "All the cars, lap by lap" });
  const tag = page.locator("[data-f=tag]");
  await lines.scrollIntoViewIfNeeded();
  await lines.focus();
  await page.keyboard.press("Home");
  const middle = (box: { y: number; height: number } | null) => (box ? box.y + box.height / 2 : NaN);
  const besideItsCar = async (code: string) => {
    const car = page.locator(`[data-car=${code}]`);
    await expect.poll(async () => Math.abs(middle(await tag.boundingBox()) - middle(await car.boundingBox()))).toBeLessThan(6);
  };
  await expect(tag).toHaveText(/^Antonelli\s*19th\s*On the grid$/);
  await besideItsCar("ANT");
  // At the start the arrows step down the grid, and the pit lane is behind it
  for (let i = 18; i < 22; i++) await page.keyboard.press("ArrowDown");
  await expect(tag).toHaveText(new RegExp(`^${pits.last}\\s*Pit lane\\s*$`));
  await expect(lines).toHaveAttribute("aria-valuetext", new RegExp(`${pits.last} in the pit lane\\.$`));
  await besideItsCar(pits.code);
});

test("a car that started from the pit lane and went out on lap 1 is only out after that", async ({ page }) => {
  const saved = JSON.parse(await readFile(path.join(test.info().project.testDir, "../public/replays/2026/13.json"), "utf8"));
  const [last] = saved.drivers.slice(-1);
  const gone = { ...last, grid: 0, laps: 0, laptimes: [], stops: [], stints: [], status: "Retired" };
  await page.route("**/replays/2026/13.json", (route) => route.fulfill({ json: { ...saved, drivers: [...saved.drivers.slice(0, -1), gone] } }));
  await page.goto("/races/186");
  await expect(rows(page)).toHaveCount(22);
  const lines = page.getByRole("slider", { name: "All the cars, lap by lap" });
  await lines.scrollIntoViewIfNeeded();
  await lines.focus();
  await page.keyboard.press("Home");
  for (let i = 1; i < 22; i++) await page.keyboard.press("ArrowDown");
  await expect(lines).toHaveAttribute("aria-valuetext", new RegExp(`${last.last} in the pit lane\\.$`));
  await page.keyboard.press("PageUp");
  await expect(lines).toHaveAttribute("aria-valuetext", new RegExp(`${last.last} out\\.$`));
  await expect(page.locator("[data-f=tag]")).toHaveText(new RegExp(`^${last.last}\\s*Out$`));
});

// Where the list changes shape, and the widths between the three projects' own
for (const width of [761, 820, 900, 901, 1121, 1280]) {
  test(`every name, team and number fits at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fits(page);
  });
}

// Most Android phones are 360 px wide, the iPhone SE and mini 375
for (const width of [360, 375]) {
  test.describe(`on a ${width} px phone`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("every driver's name shows in full and nothing spills", async ({ page }) => {
      await fits(page);
    });
  });
}
