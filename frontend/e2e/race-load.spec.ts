import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// What a race page says when there's no race to draw, or not all of it. A race the API doesn't have (404) is "not
// found"; a failed load (a server error, or the 5 s timeout in lib/api-client.ts) says it couldn't load and offers to
// try again. A race with no lap file, or whose file doesn't load, still shows its result, with a line from each start to
// each finish. One not run yet says when it starts, and one just run that its result is still to come.
// Monza 2026 (race 186) and Abu Dhabi 2026 (race 1388, saved before it was run).

// the browser logs a failed request as a console error; the tests below fail these on purpose, and
// any other failed request (a missing fixture, a blocked host) still counts
const FAILED_ON_PURPOSE = /\/api\/v1\/races\/186$|\/replays\/2026\/13\.json$/;
let errors: string[] = [];
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    if (msg.text().startsWith("Failed to load resource") && FAILED_ON_PURPOSE.test(msg.location().url)) return;
    errors.push(msg.text());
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
const rows = (page: Page) => page.locator("[role=row][data-code]");
const again = (page: Page) => page.getByRole("button", { name: "Try again" });

async function saved(name: string) {
  return JSON.parse(await readFile(path.join(test.info().project.testDir, `fixtures/api/${name}.json`), "utf8"));
}

/** Fails the first call as asked and serves `body` after it. Returns a counter of the calls. */
async function failFirst(page: Page, url: string, fail: "server error" | "timeout", body: unknown) {
  const calls = { n: 0 };
  await page.route(url, async (route) => {
    calls.n += 1;
    if (calls.n > 1) return route.fulfill({ json: body });
    if (fail === "timeout") return route.abort("timedout");
    return route.fulfill({ status: 503, json: { detail: "busy" } });
  });
  return calls;
}

for (const fail of ["server error", "timeout"] as const) {
  test(`a race that fails to load (${fail}) says so, and Try again loads it`, async ({ page }) => {
    const calls = await failFirst(page, "**/api/v1/races/186", fail, await saved("races-186"));
    await page.goto("/races/186");
    await expect(headline(page)).toHaveText("Couldn't load this race.");
    await again(page).click();
    await expect(headline(page)).toContainText("Antonelli wins from 19th.");
    await expect(rows(page)).toHaveCount(22);
    expect(calls.n).toBe(2);
  });
}

// 193.5 gets a 422 from the API, and 3000000000 (past races.id's 32-bit range) a 500 (both checked on production,
// 2026-11-27), so asking would only offer a retry that can never work
for (const id of ["193.5", "3000000000"]) {
  test(`an id that can't name a race (${id}) is not found, with no request and nothing to retry`, async ({ page }) => {
    let calls = 0;
    await page.route("**/api/v1/races/**", (route) => {
      calls += 1;
      return route.fulfill({ status: 500, json: { detail: "not a race id" } });
    });
    await page.goto(`/races/${id}`);
    await expect(headline(page)).toHaveText("Race not found.");
    await expect(again(page)).toHaveCount(0);
    expect(calls).toBe(0);
  });
}

test("a race the API doesn't have is not found, with the way to every race", async ({ page }) => {
  await page.route("**/api/v1/races/186", (route) =>
    route.fulfill({ status: 404, json: { detail: "Race 186 not found" } }),
  );
  await page.goto("/races/186");
  await expect(headline(page)).toHaveText("Race not found.");
  await expect(again(page)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "See every race" })).toHaveAttribute("href", "/races");
});

test("a race with no lap file joins its start to its finish, says so, and asks for no file", async ({ page }) => {
  const race = await saved("races-186");
  const files: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/replays/")) files.push(r.url());
  });
  await page.route("**/api/v1/races/186", (route) => route.fulfill({ json: { ...race, season: 1990 } }));
  await page.goto("/races/186");
  await expect(headline(page)).toContainText("Antonelli wins from 19th.");
  await expect(
    page.getByText("There's no lap-by-lap data for this race, so the line only joins the start to the finish."),
  ).toBeVisible();
  await expect(page.locator("#flag")).toHaveRole("img");
  await expect(page.locator("#flag")).toHaveAccessibleName("Antonelli started 19th and finished 1st");
  await expect(rows(page)).toHaveCount(22);
  await expect(page.getByRole("img", { name: "Every car's start joined to its finish" })).toBeVisible();
  expect(files).toEqual([]);
  // a car that dropped out shows how many laps it did, where the others show theirs
  await expect(rows(page).last()).toContainText("Leclerc");
  await expect(rows(page).last().getByRole("cell").last()).toHaveText(/1$/);
});

test("with no lap file, a hand on the result's lines lights a car and never moves it to a lap", async ({ page }) => {
  const race = await saved("races-186");
  await page.route("**/api/v1/races/186", (route) => route.fulfill({ json: { ...race, season: 1990 } }));
  await page.goto("/races/186");
  const lines = page.getByRole("img", { name: "Every car's start joined to its finish" });
  await lines.scrollIntoViewIfNeeded();
  const car = lines.locator("[data-car=leclerc]");
  const parked = await car.getAttribute("style");
  const box = (await lines.boundingBox())!;
  for (const [x, y] of [[0.3, 0.4], [0.6, 0.9], [0.95, 0.5]]) {
    await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(page.locator("[data-f=tag]")).toBeHidden();
  }
  const place = (style: string | null) => style?.match(/translate3d\([^)]+\)/)?.[0];
  expect(place(await car.getAttribute("style"))).toBe(place(parked));
  // nothing for a screen reader to hear about laps either
  await expect(lines).not.toHaveAttribute("aria-valuetext");
});

test("a lap file that doesn't load says so, and Try again draws the race", async ({ page }) => {
  let calls = 0;
  await page.route("**/replays/2026/13.json", (route) => {
    calls += 1;
    return calls === 1 ? route.fulfill({ status: 503 }) : route.continue();
  });
  await page.goto("/races/186");
  await expect(page.getByText("The lap-by-lap data didn't load, so the line only joins the start to the finish.")).toBeVisible();
  await expect(rows(page)).toHaveCount(22);
  await again(page).click();
  await expect(page.locator("#flag")).toHaveRole("slider");
  await expect(page.getByText("Past Russell on lap 50, and 3.857 seconds clear at the flag.")).toBeVisible();
});

test("a race not run yet says when it starts, on the reader's clock, and takes questions", async ({ page }) => {
  // 13:00 UTC on Sunday; the suite's browser runs on the machine's own zone, so only the day and the wait are read
  await page.clock.setFixedTime(new Date("2026-12-02T09:00:00Z"));
  await page.goto("/races/1388");
  await expect(headline(page)).toContainText("Abu Dhabi, 6 December.");
  await expect(page.getByText(/^Lights out in 4 days and 4 hours, on Sunday at /)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your AI race engineer" })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Full result" })).toHaveCount(0);
});

test("a race just run, with no result yet, says the result is still to come", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-06T18:00:00Z"));
  await page.goto("/races/1388");
  await expect(headline(page)).toContainText("The result isn't in yet.");
  await expect(page.getByText("The race was on 6 December. It goes on the flag once the result is in.")).toBeVisible();
});
