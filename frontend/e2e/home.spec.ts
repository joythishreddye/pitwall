import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The homepage: the season, mapped (DESIGN.md, The homepage). The briefing picks the point of the year, so each test
// serves one saved example from e2e/fixtures/api/briefing/ and fixes the clock to its moment; the season's calendar
// (seasons-2026-races.json, saved before Qatar) brings the tracks and winners.
//
// floor-ok: the briefing homepage's tests (its hero, the engineer's lines, both tables, the next-race panel, the
// chips) went with that page, which his Dec 13 answer 3 removed from the homepage (task 021, AC5); its components
// stay in the repo, unimported. These tests cover the map's three states, its doors, the keyboard, the phone column
// and the live ask box.

test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

test.use({ timezoneId: "America/Los_Angeles" });

const API = () => path.join(test.info().project.testDir, "fixtures/api");
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

/** Watch for console errors and chat requests. */
function watch(page: Page) {
  const errors: string[] = [];
  const chat: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/chat")) chat.push(req.url());
  });
  return { errors, chat };
}

/** Serve one saved briefing example and fix the clock to its moment. */
async function open(page: Page, example: string, at: string) {
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", `${example}.json`) }),
  );
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/");
  await expect(page.locator("[data-map-field] svg").first()).toBeVisible();
}

const doors = (page: Page) => page.locator("[data-doors]");

test("off-season: the season's 23 tracks, one headline, one line and the ask box, and nothing calls the chat", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The 2026 season, track by track.");
  await expect(page.getByRole("list", { name: "The 2026 season's races" }).getByRole("button")).toHaveCount(23);
  await expect(page.getByRole("button", { name: "Round 1, Australian Grand Prix: won by Russell, Mercedes" })).toBeAttached();
  await expect(page.getByRole("textbox", { name: "Ask the race engineer" })).toHaveAttribute(
    "placeholder",
    "How did Antonelli win the 2026 title?",
  );
  // The briefing homepage's parts are gone (his Dec 13 answer 3)
  await expect(page.locator('section[aria-labelledby="hero-heading"]')).toHaveCount(0);
  await expect(page.getByText("FINAL STANDINGS")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
  await expect(page).toHaveScreenshot("home-off-season.png", { fullPage: true });
});

test("race week: the lens parks on the next race with a countdown, and its doors ask about it or open it", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Abu Dhabi, this Sunday.");
  const timer = page.getByRole("timer", { name: "Time to the race" });
  await expect(timer).toHaveText("Lights out in 3d 01:00:00");
  await expect(doors(page).getByRole("link", { name: "Open the race" })).toHaveAttribute("href", "/races/1388");
  await expect(page).toHaveScreenshot("home-race-week.png", { fullPage: true });
  await doors(page).getByRole("button", { name: "Ask the engineer" }).click();
  await expect(page.getByRole("textbox", { name: "Ask the race engineer" })).toHaveValue(
    "What should I know before the 2026 Abu Dhabi Grand Prix?",
  );
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("after a race: the race's track lit, its podium in the lens, its winner's question behind the door", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, "after-race-abu-dhabi", "2026-12-07T12:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Verstappen wins in Abu Dhabi.");
  await expect(page.locator("[data-map-field] ol").first()).toContainText(["Verstappen"]);
  await expect(page).toHaveScreenshot("home-after-race.png", { fullPage: true });
  await doors(page).getByRole("button", { name: "Ask the engineer" }).click();
  await expect(page.getByRole("textbox", { name: "Ask the race engineer" })).toHaveValue(
    "How did Verstappen win the 2026 Abu Dhabi Grand Prix?",
  );
  await expect(doors(page).getByRole("link", { name: "Open the race" })).toHaveAttribute("href", "/races/1388");
  expect(seen.errors).toEqual([]);
});

test("the keyboard: Enter on a track opens its doors, and asking fills the box with that race's question", async ({
  page,
}) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const track = page.getByRole("button", { name: /^Round 5, Canadian Grand Prix/ });
  await track.focus();
  await page.keyboard.press("Enter");
  const ask = doors(page).getByRole("button", { name: "Ask the engineer" });
  await expect(ask).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Ask the race engineer" })).toHaveValue(
    "How did Antonelli win the 2026 Canadian Grand Prix?",
  );
  await expect(page.getByRole("textbox", { name: "Ask the race engineer" })).toBeFocused();
});

test("the keyboard goes on from a track's doors to the next track, not back to round 1", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await page.getByRole("button", { name: /^Round 5, Canadian Grand Prix/ }).focus();
  await page.keyboard.press("Enter");
  await expect(doors(page).getByRole("button", { name: "Ask the engineer" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(doors(page).getByRole("link", { name: "Open the race" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /^Round 6, Monaco Grand Prix/ })).toBeFocused();
});

test("Shift+Tab from round 1 leaves the map backwards, past its doors", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await page.getByRole("button", { name: /^Round 1, / }).focus();
  await expect(doors(page).getByRole("link", { name: "Open the race" })).toBeVisible();
  const inMap = () => page.evaluate(() => !!document.activeElement?.closest("[data-map-field]"));
  // Round 1's two doors come first on the way back, then the page above the map
  for (let i = 0; i < 3 && (await inMap()); i++) await page.keyboard.press("Shift+Tab");
  expect(await inMap()).toBe(false);
});

test("Tab from the last round's doors leaves the map forwards", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await page.getByRole("button", { name: /^Round 23, / }).focus();
  await page.keyboard.press("Enter");
  await expect(doors(page).getByRole("button", { name: "Ask the engineer" })).toBeFocused();
  const inMap = () => page.evaluate(() => !!document.activeElement?.closest("[data-map-field]"));
  for (let i = 0; i < 3 && (await inMap()); i++) await page.keyboard.press("Tab");
  expect(await inMap()).toBe(false);
});

test("a mouse that rests on a track and then moves to its neighbour moves the lens and its doors there", async ({
  page,
}) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  // A phone has no mouse: its lens follows the scroll (the phone tests below)
  if (phone(page)) return;
  const box = await page.locator("[data-map-field]").boundingBox();
  const at = (fx: number) => [(box?.x ?? 0) + (box?.width ?? 0) * fx, (box?.y ?? 0) + 60] as const;
  await page.mouse.move(...at(1 / 16), { steps: 4 });
  const openRace = doors(page).getByRole("link", { name: "Open the race" });
  await expect(openRace).toHaveAttribute("href", "/races/174");
  await page.mouse.move(...at(3 / 16), { steps: 4 });
  await expect(openRace).toHaveAttribute("href", "/races/175");
});

test("a click on a track opens its doors (a tap on a phone)", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  if (phone(page)) {
    // On a phone the scroll picks the track: at rest, the lens settles on the first and its doors open
    await expect(doors(page).getByRole("link", { name: "Open the race" })).toHaveAttribute("href", "/races/174");
    return;
  }
  const field = page.locator("[data-map-field]");
  const box = await field.boundingBox();
  // The top-left track is round 1
  await field.click({ position: { x: (box?.width ?? 0) / 16, y: 60 } });
  await expect(doors(page).getByRole("link", { name: "Open the race" })).toHaveAttribute("href", "/races/174");
});

test("on a phone, a swipe right after a tap lets the lens go, so it follows the scroll again", async ({ page }) => {
  if (!phone(page)) return;
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const openRace = doors(page).getByRole("link", { name: "Open the race" });
  await expect(openRace).toHaveAttribute("href", "/races/174");
  // Tap the third track down the column, then swipe at once: the finger drags, and the page scrolls within moments
  const field = page.locator("[data-map-field]");
  const third = await page.locator('[data-map-field] path[pathLength="1"]').nth(2).boundingBox();
  const box = await field.boundingBox();
  await field.click({
    position: { x: (third?.x ?? 0) - (box?.x ?? 0) + (third?.width ?? 0) / 2, y: (third?.y ?? 0) - (box?.y ?? 0) + (third?.height ?? 0) / 2 },
  });
  const tapped = await openRace.getAttribute("href");
  expect(tapped).not.toBe("/races/174");
  await page.evaluate(() => {
    const at = (y: number) => [new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: y })];
    window.dispatchEvent(new TouchEvent("touchstart", { touches: at(600), bubbles: true }));
    window.dispatchEvent(new TouchEvent("touchmove", { touches: at(560), bubbles: true }));
    window.scrollBy(0, 2400);
  });
  // At rest, the lens and its doors are on a track the scroll reached, not the tapped one
  await expect(openRace).toBeVisible();
  await expect.poll(() => openRace.getAttribute("href"), { timeout: 4000 }).not.toBe(tapped);
});

test("race week: a mouse that rests on another track and then leaves the map sends the lens back to the race", async ({
  page,
}) => {
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  const open1388 = doors(page).getByRole("link", { name: "Open the race" });
  await expect(open1388).toHaveAttribute("href", "/races/1388");
  // A phone has no mouse: its lens stays on the race until the scroll or a tap moves it (the tests above)
  if (phone(page)) return;
  const box = await page.locator("[data-map-field]").boundingBox();
  // Rest on the top-left track (round 1) until its doors open
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 16, (box?.y ?? 0) + 60, { steps: 4 });
  await expect(open1388).toHaveAttribute("href", "/races/174");
  // Leave upwards, inside the hold radius, to the top bar
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 16, 4, { steps: 4 });
  await expect(open1388).toHaveAttribute("href", "/races/1388", { timeout: 6000 });
});

test("race week: a resize right after the mouse leaves still brings back the race's doors", async ({ page }) => {
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  const openRace = doors(page).getByRole("link", { name: "Open the race" });
  await expect(openRace).toHaveAttribute("href", "/races/1388");
  // A phone has no mouse: its lens follows the scroll (the phone tests)
  if (phone(page)) return;
  const box = await page.locator("[data-map-field]").boundingBox();
  const size = page.viewportSize() ?? { width: 1440, height: 900 };
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 16, (box?.y ?? 0) + 60, { steps: 4 });
  await expect(openRace).toHaveAttribute("href", "/races/174");
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 16, 4, { steps: 2 });
  await page.setViewportSize({ width: size.width - 40, height: size.height });
  await expect(openRace).toHaveAttribute("href", "/races/1388", { timeout: 6000 });
  await expect(doors(page)).toBeVisible();
});

test("race week opens on the parked race's doors, first in the column on a phone, and the ask box stays in view", async ({
  page,
}) => {
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(doors(page).getByRole("link", { name: "Open the race" })).toHaveAttribute("href", "/races/1388");
  await expect(doors(page)).toBeInViewport();
  // On a phone the column scrolls under a sticky ask box; on a laptop the page fits the window
  await page.mouse.wheel(0, 1500);
  await expect(page.locator("#ask")).toBeInViewport();
});

test("the lens's label reads whole at every width (inside the lens under its track, or a caption) and its doors stay on the map", async ({
  page,
}) => {
  for (const [example, at] of [
    ["off-season-2026", "2026-12-13T18:00:00Z"],
    ["race-week-abu-dhabi", "2026-12-03T12:00:00Z"],
    ["after-race-abu-dhabi", "2026-12-07T12:00:00Z"],
  ]) {
    await open(page, example, at);
    if (example !== "off-season-2026") await expect(doors(page)).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const label = document.querySelector<HTMLElement>("[data-lens-label]");
          const ring = document.querySelector<HTMLElement>("[data-lens-ring]");
          const field = document.querySelector<HTMLElement>("[data-map-field]");
          const door = document.querySelector<HTMLElement>("[data-doors]");
          if (!label || !ring || !field || !door || getComputedStyle(label).opacity !== "1") return "no lens yet";
          const f = field.getBoundingClientRect();
          const d = door.getBoundingClientRect();
          if (getComputedStyle(door).visibility === "visible" && (d.left < f.left || d.right > f.right)) return "doors off the map";
          const l = label.getBoundingClientRect();
          const g = ring.getBoundingClientRect();
          // The doors cover neither the label nor the lens
          const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          if (getComputedStyle(door).visibility === "visible" && overlaps(d, l)) return "doors over the label";
          const [cx, cy, r] = [g.left + g.width / 2, g.top + g.height / 2, (g.width - 10) / 2];
          const nearest = (x: number, y: number) =>
            Math.hypot(Math.min(Math.max(cx, d.left), d.right) - x, Math.min(Math.max(cy, d.top), d.bottom) - y);
          if (getComputedStyle(door).visibility === "visible" && nearest(cx, cy) < r - 1) return "doors over the lens";
          if (getComputedStyle(label).clipPath === "none") return l.left >= f.left && l.right <= f.right ? "whole" : "label off the map";
          // Inside the lens, the label sits under the track it names, never over it (a podium's five lines are a caption)
          if (l.top < cy + 0.3 * r) return "label over the track";
          // Inside the lens, every line's words sit within the circle (the dark ground's corners may be clipped)
          const lines = Array.from(label.querySelectorAll<HTMLElement>(":scope > span, :scope > b, :scope > em, :scope > ol > li"));
          const inside = lines.every((line) => {
            const range = document.createRange();
            range.selectNodeContents(line);
            const t = range.getBoundingClientRect();
            return [t.left, t.right].every((x) => [t.top, t.bottom].every((y) => Math.hypot(x - cx, y - cy) <= r + 1));
          });
          return lines.length && inside ? "whole" : "label cut by the lens";
        }),
      )
      .toBe("whole");
  }
});

/** Each door is the control under its own centre: nothing (the sticky ask box on a phone) covers it. */
async function expectDoorsTappable(page: Page) {
  for (const name of ["Ask the engineer", "Open the race"]) {
    const control = doors(page).getByRole(name === "Open the race" ? "link" : "button", { name });
    await expect(control).toBeInViewport();
    await expect
      .poll(() =>
        control.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!hit && el.contains(hit);
        }),
      )
      .toBe(true);
  }
}

/** The lens's label (in the lens or as a caption) is on screen and nothing covers it: not the ask box, not the doors. */
async function expectLabelClear(page: Page) {
  const label = page.locator("[data-lens-label]");
  await expect.poll(() => label.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await expect
    .poll(() =>
      label.evaluate((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) return "off screen";
        const over = [document.getElementById("ask"), document.querySelector("[data-doors]")]
          .map((n) => n?.getBoundingClientRect())
          .find((o) => o && o.width > 0 && o.top < r.bottom && o.bottom > r.top && o.left < r.right && o.right > r.left);
        return over ? "covered" : "clear";
      }),
    )
    .toBe("clear");
}

/** The lens's label is never under the ask box or the doors: clear, or stepped aside while an answer leaves no room. */
async function expectLabelNotCovered(page: Page) {
  await expect
    .poll(() =>
      page.locator("[data-lens-label]").evaluate((el) => {
        if (getComputedStyle(el).opacity === "0") return "aside";
        const r = el.getBoundingClientRect();
        const over = [document.getElementById("ask"), document.querySelector("[data-doors]")]
          .map((n) => n?.getBoundingClientRect())
          .find((o) => o && o.width > 0 && o.top < r.bottom && o.bottom > r.top && o.left < r.right && o.right > r.left);
        return over ? "covered" : "ok";
      }),
    )
    .not.toBe("covered");
}

test("a parked race's doors can be tapped on arrival, nothing over them, on a tall and a shorter phone screen", async ({
  page,
}) => {
  for (const height of phone(page) ? [900, 844, 740] : [page.viewportSize()?.height ?? 900]) {
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height });
    for (const [example, at] of [
      ["race-week-abu-dhabi", "2026-12-03T12:00:00Z"],
      ["after-race-abu-dhabi", "2026-12-07T12:00:00Z"],
    ]) {
      await open(page, example, at);
      await expectDoorsTappable(page);
      await expectLabelClear(page);
    }
  }
});

test("race week past the briefing's validUntil, with no fresh one, stops saying the race is on", async ({ page }) => {
  const saved = JSON.parse(readFileSync(path.join(API(), "briefing", "race-week-abu-dhabi.json"), "utf8"));
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ json: { ...saved, phase: "under_way", validUntil: "2026-12-06T15:00:00Z" } }),
  );
  await page.clock.setFixedTime(new Date("2026-12-06T18:00:00Z"));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Abu Dhabi: checking for the latest.");
  await expect(page.locator("[data-lens-label]")).toContainText("Checking for the latest");
  await expect(page.getByText("the race is on")).toHaveCount(0);
});

test("a calendar that keeps failing shows one notice through its retries, then stops asking", async ({ page }) => {
  // About 95 seconds of the page's clock, run frame by frame
  test.setTimeout(90_000);
  let asked = 0;
  await page.route("**/api/v1/seasons/2026/races**", (route) => {
    asked++;
    return route.fulfill({ status: 500, json: { detail: "down" } });
  });
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", "off-season-2026.json") }),
  );
  await page.clock.install({ time: new Date("2026-12-13T18:00:00Z") });
  await page.goto("/");
  const notice = page.getByTestId("data-link-down");
  await expect(notice).toBeVisible();
  // Four automatic retries, 15 seconds apart; the notice stays up through each one, so its count isn't restarted
  for (let i = 1; i <= 4; i++) {
    await page.clock.runFor(16_000);
    await expect.poll(() => asked).toBe(1 + i);
    await expect(notice).toBeVisible();
  }
  await expect(notice).toContainText("Still no signal");
  // Two more retry intervals pass with no request
  await page.clock.runFor(31_000);
  expect(asked).toBe(5);
});

test("a season with no tracks on file says so instead of drawing an empty map", async ({ page }) => {
  const seen = watch(page);
  await page.route("**/api/v1/seasons/2026/races**", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", "off-season-2026.json") }),
  );
  await page.clock.setFixedTime(new Date("2026-12-13T18:00:00Z"));
  await page.goto("/");
  await expect(page.getByText("The 2026 season's tracks aren't on file yet.")).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test("the ask box answers live through the engineer, only when asked", async ({ page }) => {
  const asked: unknown[] = [];
  await page.route("**/api/v1/chat", (route) => {
    asked.push(route.request().postDataJSON());
    const events = [{ type: "token", data: "Antonelli won it by 40 points." }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
  // An empty box asks its placeholder question
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  const answers = page.getByRole("log", { name: "Answers" });
  await expect(answers).toContainText("How did Antonelli win the 2026 title?");
  await expect(answers).toContainText("Antonelli won it by 40 points.");
  expect(asked).toHaveLength(1);
  await expect(page.locator("#ask").getByRole("link", { name: "Open the chat" })).toHaveAttribute("href", "/chat");
});

test("on a short phone, a long answer that raises the ask box leaves the race's doors tappable and its label uncovered", async ({ page }) => {
  await page.route("**/api/v1/chat", (route) => {
    const long = "The race came down to the last stint and the tyres. ".repeat(24);
    const events = [{ type: "token", data: long }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  if (phone(page)) await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 740 });
  // Race week's label and after a race's podium (a caption over the lens on a phone)
  for (const [example, at] of [
    ["race-week-abu-dhabi", "2026-12-03T12:00:00Z"],
    ["after-race-abu-dhabi", "2026-12-07T12:00:00Z"],
  ]) {
    // Each state starts with no answer kept from the last
    await page.goto("about:blank");
    await page.context().clearCookies();
    await page.evaluate(() => sessionStorage.clear()).catch(() => {});
    await open(page, example, at);
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expectDoorsTappable(page);
    await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
    await expect(page.getByRole("log", { name: "Answers" })).toContainText("the last stint");
    await expectDoorsTappable(page);
    await expectLabelNotCovered(page);
  }
});

/** A chat that answers at length, raising the ask box. */
async function longAnswers(page: Page) {
  await page.route("**/api/v1/chat", (route) => {
    const long = "The race came down to the last stint and the tyres. ".repeat(24);
    const events = [{ type: "token", data: long }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
}

test("on a taller phone after a race, a long answer leaves the podium and the doors both in view", async ({ page }) => {
  if (!phone(page)) return;
  await longAnswers(page);
  await open(page, "after-race-abu-dhabi", "2026-12-07T12:00:00Z");
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("the last stint");
  await expectDoorsTappable(page);
  await expectLabelClear(page);
});

test("on a phone, a drag inside the ask box's answers keeps the tapped track", async ({ page }) => {
  if (!phone(page)) return;
  await longAnswers(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const field = page.locator("[data-map-field]");
  const second = await page.locator('[data-map-field] path[pathLength="1"]').nth(1).boundingBox();
  const box = await field.boundingBox();
  await field.click({
    position: { x: (second?.x ?? 0) - (box?.x ?? 0) + (second?.width ?? 0) / 2, y: (second?.y ?? 0) - (box?.y ?? 0) + (second?.height ?? 0) / 2 },
  });
  const openRace = doors(page).getByRole("link", { name: "Open the race" });
  const tapped = await openRace.getAttribute("href");
  await doors(page).getByRole("button", { name: "Ask the engineer" }).click();
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  const log = page.getByRole("log", { name: "Answers" });
  await expect(log).toContainText("the last stint");
  await log.evaluate((el) => {
    const at = (y: number) => [new Touch({ identifier: 1, target: el, clientX: 200, clientY: y })];
    el.dispatchEvent(new TouchEvent("touchstart", { touches: at(700), bubbles: true }));
    el.dispatchEvent(new TouchEvent("touchmove", { touches: at(600), bubbles: true }));
    el.scrollTop += 100;
  });
  await page.waitForTimeout(1500);
  await expect(openRace).toHaveAttribute("href", tapped ?? "");
});

test("the homepage is light, top bar and footer included, and other pages stay dark", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const bg = (selector: string) =>
    page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await bg("header")).toBe("rgb(230, 232, 232)");
  expect(await bg("body")).toBe("rgb(230, 232, 232)");
  // The ask box keeps the dark look
  expect(await bg("#ask")).toBe("rgb(21, 23, 27)");
  await page.goto("/standings");
  expect(await bg("header")).toBe("rgb(10, 11, 15)");
});

test("a phone's browser bar takes the light top bar's colour on the homepage, and the dark one elsewhere", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#E6E8E8");
  await page.goto("/standings");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0A0B0F");
});
