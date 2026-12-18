import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { headlineLines, mapWords } from "../lib/season-map";

// The homepage: the season, mapped (DESIGN.md, The homepage). The briefing picks the point of the year, so each test
// serves one saved example from e2e/fixtures/api/briefing/ and fixes the clock to its moment; the season's calendar
// (seasons-2026-races.json, saved before Qatar) brings the tracks and winners.
//
// floor-ok: the briefing homepage's tests (its hero, the engineer's lines, both tables, the next-race panel, the
// chips) went with that page, which his Dec 13 answer 3 removed from the homepage (task 021, AC5); its components
// stay in the repo, unimported. These tests cover the map's three states, the lens and its label, a click that
// fills the ask box, the keyboard, the phone column and the live ask box. The doors went with his Dec 13 look.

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

const label = (page: Page) => page.locator("[data-lens-label]");
/**
 * The label's round, "Round 23, 6 Dec" or "Round 5": the track the lens is on (still there, unseen, while the line
 * says "↵ Enter to ask" in its place).
 */
const lensRound = (page: Page) => label(page).locator("[data-round]");
/** What the label's round line says after a click, in the round's place. */
const lensCue = (page: Page) => label(page).locator("[data-cue]");
const roundIs = (n: number) => new RegExp(`^Round ${n}(,|$)`);
const box = (page: Page) => page.getByRole("textbox", { name: "Ask the race engineer" });
const field = (page: Page) => page.locator("[data-map-field]");
/** The k-th track as laid out (round order; on a phone the parked race first). */
const trackPath = (page: Page, k: number) => page.locator('[data-map-field] path[pathLength="1"]').nth(k);

/** Click (or tap) the middle of the k-th track. */
async function clickTrack(page: Page, k: number) {
  await trackPath(page, k).scrollIntoViewIfNeeded();
  const t = await trackPath(page, k).boundingBox();
  const f = await field(page).boundingBox();
  await field(page).click({
    position: { x: (t?.x ?? 0) - (f?.x ?? 0) + (t?.width ?? 0) / 2, y: (t?.y ?? 0) - (f?.y ?? 0) + (t?.height ?? 0) / 2 },
  });
}

/** The middle of the k-th track on screen. */
async function trackMiddle(page: Page, k: number): Promise<[number, number]> {
  const t = await trackPath(page, k).boundingBox();
  return [(t?.x ?? 0) + (t?.width ?? 0) / 2, (t?.y ?? 0) + (t?.height ?? 0) / 2];
}

/** The three points of the year: each saved briefing and the moment it's served at. */
const STATES = [
  ["off-season-2026", "2026-12-13T18:00:00Z"],
  ["race-week-abu-dhabi", "2026-12-03T12:00:00Z"],
  ["after-race-abu-dhabi", "2026-12-07T12:00:00Z"],
] as const;

/** A saved fixture from e2e/fixtures/api/, as the page gets it. */
function json<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(API(), file), "utf8")) as T;
}
/** What these tests read from a saved briefing (the off-season's picture, the title fight, has its drivers). */
interface SavedBriefing {
  lines: { tag: string; call: string }[];
  picture: { drivers?: { wins: number }[] };
}
/** What these tests read from a saved calendar's race. */
interface SavedRace {
  round: number;
  winner: { surname: string } | null;
}

test("off-season: the season's 23 tracks, one headline, one line and the ask box, and nothing calls the chat", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The 2026 season, track by track.");
  await expect(page.getByRole("list", { name: "The 2026 season's races" }).getByRole("button")).toHaveCount(23);
  await expect(page.getByRole("button", { name: "Round 1, Australian Grand Prix: won by Russell, Mercedes" })).toBeAttached();
  await expect(box(page)).toHaveAttribute("placeholder", "How did Antonelli win the 2026 title?");
  // The briefing homepage's parts are gone (his Dec 13 answer 3), and so are the doors (his Dec 13 look)
  await expect(page.locator('section[aria-labelledby="hero-heading"]')).toHaveCount(0);
  await expect(page.getByText("FINAL STANDINGS")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open the race" })).toHaveCount(0);
  // The lens is a window cut into the map: a white rim, no ink ring and no shadow on the page (the craft pass, round 3)
  const ring = page.locator("[data-lens-ring]");
  await expect(ring).toHaveCSS("box-shadow", "none");
  await expect(ring).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await page.waitForLoadState("networkidle");
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
  await expect(page).toHaveScreenshot("home-off-season.png", { fullPage: true });
});

test("race week: the lens parks on the next race with a countdown, and a click on it puts its question in the box", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Abu Dhabi, this Sunday.");
  const timer = page.getByRole("timer", { name: "Time to the race" });
  await expect(timer).toHaveText("Lights out in 3d 01:00:00");
  await expect(lensRound(page)).toHaveText(roundIs(23));
  await expect(label(page)).toContainText("Abu Dhabi GP");
  await expect(page).toHaveScreenshot("home-race-week.png", { fullPage: true });
  await clickTrack(page, phone(page) ? 0 : 22);
  await expect(box(page)).toHaveValue("What should I know before the 2026 Abu Dhabi GP?");
  await expect(box(page)).toBeFocused();
  // Filled, not sent
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("after a race: the race's track lit, its podium in the lens, its winner's question a click away", async ({ page }) => {
  const seen = watch(page);
  await open(page, "after-race-abu-dhabi", "2026-12-07T12:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Verstappen wins in Abu Dhabi.");
  await expect(page.locator("[data-map-field] ol").first()).toContainText(["Verstappen"]);
  await expect(page).toHaveScreenshot("home-after-race.png", { fullPage: true });
  await clickTrack(page, phone(page) ? 0 : 22);
  await expect(box(page)).toHaveValue("How did Verstappen win the 2026 Abu Dhabi GP?");
  await expect(box(page)).toBeFocused();
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("the keyboard: Enter on a track puts that race's question in the box and focuses it", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const track = page.getByRole("button", { name: /^Round 5, Canadian Grand Prix/ });
  await track.focus();
  await expect(lensRound(page)).toHaveText(roundIs(5));
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("How did Antonelli win the 2026 Canadian GP?");
  await expect(box(page)).toBeFocused();
});

test("the keyboard goes from track to track, and leaves the map at round 1 backwards and the last round forwards", async ({
  page,
}) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await page.getByRole("button", { name: /^Round 5, / }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /^Round 6, / })).toBeFocused();
  const inMap = () => page.evaluate(() => !!document.activeElement?.closest("[data-map-field]"));
  await page.getByRole("button", { name: /^Round 1, / }).focus();
  await page.keyboard.press("Shift+Tab");
  expect(await inMap()).toBe(false);
  await page.getByRole("button", { name: /^Round 23, / }).focus();
  await page.keyboard.press("Tab");
  expect(await inMap()).toBe(false);
});

test("the keyboard's focus on a track shows on the lens: a red rim held while it stays, gone once it leaves the map", async ({
  page,
}) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const rim = page.locator("[data-ring-focus]");
  await expect(rim).toBeHidden();
  await page.getByRole("button", { name: /^Round 5, / }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /^Round 6, / })).toBeFocused();
  await expect(lensRound(page)).toHaveText(roundIs(6));
  await expect(rim).toBeVisible();
  expect(await rim.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgb(217, 0, 27)");
  if (!phone(page)) {
    // The mouse taking the lens to another track takes the rim with it, though the focus stays: the rim marks the
    // focused track only while the lens is on it
    await page.mouse.move(...(await trackMiddle(page, 20)), { steps: 4 });
    await expect(rim).toBeHidden();
    await expect(page.getByRole("button", { name: /^Round 6, / })).toBeFocused();
  }
  // Tabbing on out of the map takes it away
  await page.getByRole("button", { name: /^Round 23, / }).focus();
  await page.keyboard.press("Tab");
  await expect(rim).toBeHidden();
});

test("a new layout keeps the lens and its red rim on the track the keyboard holds", async ({ page }) => {
  // Claude review (Dec 16): a resize or a zoom set the lens up again and sent it home, and the keyboard's rim rode it
  // there while the focus stayed on its track
  if (phone(page)) return;
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const rim = page.locator("[data-ring-focus]");
  await page.getByRole("button", { name: /^Round 5, / }).focus();
  await page.keyboard.press("Tab");
  await expect(lensRound(page)).toHaveText(roundIs(6));
  await expect(rim).toBeVisible();
  const [was] = await trackMiddle(page, 5);
  // Another laptop (or tablet) width: the map lays out again once the size rests (200ms), and its tracks move
  const size = page.viewportSize() ?? { width: 1440, height: 900 };
  await page.setViewportSize({ width: size.width + 160, height: size.height });
  await expect.poll(async () => Math.abs((await trackMiddle(page, 5))[0] - was)).toBeGreaterThan(4);
  // Past the new lens's first frames (a lens sent elsewhere would have swapped its label by now): still round 6's,
  // its rim held, over round 6 where it now is
  await page.waitForTimeout(1000);
  await expect(page.getByRole("button", { name: /^Round 6, / })).toBeFocused();
  await expect(lensRound(page)).toHaveText(roundIs(6));
  await expect(rim).toBeVisible();
  const ring = await page.locator("[data-lens-ring]").boundingBox();
  const [tx, ty] = await trackMiddle(page, 5);
  const r = (ring?.width ?? 0) / 2;
  expect(r).toBeGreaterThan(0);
  expect(Math.hypot((ring?.x ?? 0) + r - tx, (ring?.y ?? 0) + r - ty)).toBeLessThan(r * 0.7);
});

test("while the engineer thinks, the lens's rim pulses red, and it stops when the first words come", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/v1/chat", async (route) => {
    await held;
    const events = [{ type: "token", data: "The race came down to the last stint." }, { type: "done" }];
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const wait = page.locator("[data-ring-wait]");
  await expect(wait).toHaveCount(0);
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(wait).toHaveCount(1);
  // One message while it thinks: the box doesn't invite the next question yet (critic 4: "Ask me more" beside the
  // waiting answer said two things at once); on a laptop it does once the answer is in
  const next = page.locator("#ask [data-follow-up]");
  await expect(next).toHaveCount(0);
  // From 1100px the waiting answer keeps to the box's height
  if ((page.viewportSize()?.width ?? 0) >= 1100) await expectBoxHeight(page, "waiting");
  // Under reduced motion (these tests' default) it holds steady; with motion it pulses
  expect(await wait.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(() => wait.evaluate((el) => getComputedStyle(el).animationName)).toBe("ring-wait");
  release();
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("the last stint");
  await expect(wait).toHaveCount(0);
  if ((page.viewportSize()?.width ?? 0) >= 1100) {
    await expect(next).toBeVisible();
    await expectBoxHeight(page, "a short answer");
  }
});

test("an answer put away while the engineer thinks takes the rim's pulse with it", async ({ page }) => {
  // The guidelines review (round 4): the rim kept pulsing after Hide or Escape, with no answer open for the map to wait
  // with. Ask's equalizer carries on: it follows the ask, which is still under way
  await page.route("**/api/v1/chat", () => new Promise(() => {}));
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const wait = page.locator("[data-ring-wait]");
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(wait).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("log", { name: "Answers" })).toHaveCount(0);
  await expect(wait).toHaveCount(0);
});

test("after a failed ask the question waits in the field with Retry, and an emptied field stays empty", async ({
  page,
}) => {
  // Codex review (Dec 16): emptying the field brought the failed question straight back
  await page.route("**/api/v1/chat", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const send = page.locator("#ask button[type='submit']");
  // From 1100px the box's "Ask me more" waits till an answer is in: beside a failed one it said two things at once
  const next = page.locator("#ask [data-follow-up]");
  const wide = (page.viewportSize()?.width ?? 0) >= 1100;
  await box(page).fill("Who won in Monaco?");
  await send.click();
  await expect(send).toHaveText("Retry");
  await expect(box(page)).toHaveValue("Who won in Monaco?");
  // The failure says so once, in its alert, with no "No answer came back" over it
  const answers = page.getByRole("log", { name: "Answers" });
  await expect(answers.getByRole("alert")).toContainText("Can't reach PitWall's race engineer");
  await expect(answers).not.toContainText("No answer came back");
  if (wide) {
    await expect(next).toHaveCount(0);
    await expectBoxHeight(page, "a failure");
  }
  await box(page).fill("");
  await expect(box(page)).toHaveValue("");
  await expect(send).toHaveText("Ask");
  // Emptied, the field doesn't bring "Ask me more" back beside the failure (Claude review, Dec 16)
  if (wide) await expect(next).toHaveCount(0);
});

test("a reload while the engineer answers keeps the question and says no answer came back", async ({ page }) => {
  // Claude review (Dec 16): the tab keeps only finished messages (use-chat.ts), so after a reload mid-answer the thread
  // ends on the question; on a laptop the dark band showed it alone, with nothing under it
  await page.route("**/api/v1/chat", () => new Promise(() => {}));
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await box(page).fill("Who won in Monaco?");
  await page.locator("#ask button[type='submit']").click();
  const answers = page.getByRole("log", { name: "Answers" });
  await expect(answers).toContainText("Transmitting");
  await page.reload();
  await expect(page.locator("[data-map-field] svg").first()).toBeVisible();
  await expect(answers).toContainText("Who won in Monaco?");
  await expect(answers).toContainText("No answer came back. Try asking again.");
  // One message: from 1100px the box doesn't invite the next question beside it, and the surface keeps its height
  if ((page.viewportSize()?.width ?? 0) >= 1100) {
    await expect(page.locator("#ask [data-follow-up]")).toHaveCount(0);
    await expectBoxHeight(page, "no answer came back");
  }
});

test("on a phone a long question keeps to two lines over its answer, so the answer still has room", async ({ page }) => {
  // Codex review (Dec 16): a long question took the short phone's whole answer room and ran into the field
  if (!phone(page)) return;
  await page.setViewportSize({ width: 390, height: 740 });
  await longAnswers(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await box(page).fill("Why did the title go to the last race, and what did each of the contenders need there? ".repeat(4));
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  const answers = page.getByRole("log", { name: "Answers" });
  await expect(answers).toContainText("the last stint");
  const m = await answers.evaluate((log) => {
    const q = log.firstElementChild?.querySelector("p");
    const scroller = log.querySelector<HTMLElement>("[data-more]");
    const form = document.querySelector("#ask form");
    if (!q || !scroller || !form) return null;
    return {
      lines: Math.round(q.getBoundingClientRect().height / parseFloat(getComputedStyle(q).lineHeight)),
      room: scroller.clientHeight,
      over: Math.round(log.getBoundingClientRect().bottom - form.getBoundingClientRect().top),
    };
  });
  expect(m?.lines).toBe(2);
  expect(m?.room).toBeGreaterThan(30);
  expect(m?.over).toBeLessThanOrEqual(0);
});

test("a mouse that rests on a track and then moves to its neighbour moves the lens there", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  // A phone has no mouse: its lens follows the scroll (the phone tests below)
  if (phone(page)) return;
  await page.mouse.move(...(await trackMiddle(page, 0)), { steps: 4 });
  await expect(lensRound(page)).toHaveText(roundIs(1));
  await page.mouse.move(...(await trackMiddle(page, 1)), { steps: 4 });
  await expect(lensRound(page)).toHaveText(roundIs(2));
});

test("the lens stays over the tracks: the mouse on the words or the ask box is a plain pointer, and a track's is a hand", async ({
  page,
}) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  if (phone(page)) return;
  const cursor = () => field(page).evaluate((el) => el.style.cursor);
  const [x0, y0] = await trackMiddle(page, 0);
  await page.mouse.move(x0, y0, { steps: 4 });
  await expect.poll(cursor).toBe("pointer");
  // Between two tracks the mouse is a plain pointer
  const [x1] = await trackMiddle(page, 1);
  const a = await trackPath(page, 0).boundingBox();
  const b = await trackPath(page, 1).boundingBox();
  await page.mouse.move(((a?.x ?? 0) + (a?.width ?? 0) + (b?.x ?? x1)) / 2, y0, { steps: 2 });
  await expect.poll(cursor).toBe("");
  // Down past the last row, over the headline and on to the ask box: the lens stays over the tracks
  const ask = await page.locator("#ask").boundingBox();
  const head = await page.getByRole("heading", { level: 1 }).boundingBox();
  await page.mouse.move((head?.x ?? 0) + 60, (head?.y ?? 0) + (head?.height ?? 0) / 2, { steps: 8 });
  await page.mouse.move((ask?.x ?? 0) + (ask?.width ?? 0) / 2, (ask?.y ?? 0) + (ask?.height ?? 0) / 2, { steps: 8 });
  const lowest = await page
    .locator('[data-map-field] path[pathLength="1"]')
    .evaluateAll((paths) => Math.max(...paths.map((p) => p.getBoundingClientRect().bottom)));
  const ringY = () =>
    page.locator("[data-lens-ring]").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    });
  for (let i = 0; i < 4; i++) {
    expect(await ringY()).toBeLessThanOrEqual(lowest + 26);
    await page.waitForTimeout(150);
  }
});

test("the map runs down to the words; an answer opens from its top, and Hide or Escape puts it away", async ({
  page,
}) => {
  // The craft pass (Dec 14): no room is kept free for an answer (it left a hole beside the last row on a wide window
  // and crushed the map on a short laptop); on a laptop the answer takes the headline's place, and the map never
  // moves (the next test). Round 3 (S1): from 1100px the engineer's line sits in the ask box, so the words' top is the
  // headline's or the box's, whichever is higher
  if (phone(page)) return;
  await longAnswers(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const gap = () =>
    page.evaluate(() => {
      const h1 = document.querySelector("h1");
      const box = document.getElementById("ask");
      if (!h1 || !box) return -1;
      const range = document.createRange();
      range.selectNodeContents(h1);
      const headTop = Math.min(range.getBoundingClientRect().top, box.getBoundingClientRect().top);
      const tracks = Array.from(document.querySelectorAll('[data-map-field] path[pathLength="1"]')).map((p) =>
        p.getBoundingClientRect(),
      );
      return Math.round(headTop - Math.max(...tracks.map((t) => t.bottom)));
    });
  await expect.poll(gap).toBeGreaterThan(0);
  expect(await gap()).toBeLessThan(90);
  const ask = page.locator("#ask").getByRole("button", { name: "Ask" });
  const answers = page.getByRole("log", { name: "Answers" });
  await ask.click();
  await expect(answers).toContainText("the last stint");
  // From its top: the question in view, the answer's first lines under it
  await expect(answers.getByText("How did Antonelli win the 2026 title?")).toBeInViewport();
  expect(await answers.evaluate((el) => el.scrollTop)).toBe(0);
  if ((page.viewportSize()?.width ?? 0) >= 1100) {
    // On a laptop the answer takes the headline's place: the headline steps aside, and the answer covers no track
    await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
    const top = await answers.evaluate((el) => el.getBoundingClientRect().top);
    const lowest = await page
      .locator('[data-map-field] path[pathLength="1"]')
      .evaluateAll((paths) => Math.max(...paths.map((p) => p.getBoundingClientRect().bottom)));
    expect(top).toBeGreaterThan(lowest);
  }
  // Tab reaches the answer, so the keyboard can scroll a long one; its ring is drawn inside, on the dark (polled: under
  // reduced motion the ring still takes a 0.01ms transition, so a read in the same frame sees its starting values)
  const ringOffset = (el: Element) =>
    el.matches(":focus-visible") ? getComputedStyle(el).outlineOffset : "no focus ring";
  await page.getByRole("button", { name: "Hide the answer" }).focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => answers.locator("[data-more]").evaluate(ringOffset)).toBe("-2px");
  await page.getByRole("button", { name: "Hide the answer" }).click();
  await expect(answers).toHaveCount(0);
  // Focus stays with the reader: on a laptop in the question field; under 1100px, where Hide went with the answer, on
  // the box itself (on a phone a focused field would open the keyboard)
  const wide = (page.viewportSize()?.width ?? 0) >= 1100;
  await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? "")).toBe(wide ? "ask-input" : "ask");
  // The next question brings the answers back; Escape inside the box puts them away too
  await ask.click();
  await expect(answers).toContainText("the last stint");
  await page.keyboard.press("Escape");
  await expect(answers).toHaveCount(0);
  if (!wide) {
    // Hide from the keyboard puts focus on the box: its ring is drawn inside it, on the dark (outside, white on the
    // light page, it couldn't be seen)
    await ask.click();
    await expect(answers).toContainText("the last stint");
    await page.getByRole("button", { name: "Hide the answer" }).press("Enter");
    await expect(answers).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? "")).toBe("ask");
    await expect.poll(() => page.locator("#ask").evaluate(ringOffset)).toBe("-2px");
  }
});

test("a click on a track puts its question in the box (a tap on a phone)", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  if (phone(page)) {
    // On a phone the scroll picks the track: at rest, the lens settles on the first
    await expect(lensRound(page)).toHaveText(roundIs(1));
  }
  await clickTrack(page, 0);
  await expect(lensRound(page)).toHaveText(roundIs(1));
  await expect(box(page)).toHaveValue("How did Russell win the 2026 Australian GP?");
  await expect(box(page)).toBeFocused();
});

// The craft pass, round 2 (U4): a click paid off only in the ask box, far from where the reader looked (S2)
test("after a click the label says Enter to ask, until the reader types or points at another track", async ({
  page,
}) => {
  const ring = page.locator("[data-lens-ring]");
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await clickTrack(page, 0);
  await expect(lensCue(page)).toHaveCSS("visibility", "visible");
  // The words shown (a touch screen's "Tap Ask to send" is display: none under the suite's mouse)
  await expect(lensCue(page)).toHaveText("↵ Enter to ask", { useInnerText: true });
  // In the round's place: the round is still there, unseen
  await expect(lensRound(page)).toHaveCSS("visibility", "hidden");
  await expect(lensRound(page)).toHaveText(roundIs(1));
  // Under reduced motion (as the suite runs) the ring and the box's edge don't flash and the question doesn't type in
  await expect(page.locator("[data-ring-flash]")).toBeHidden();
  await expect(page.locator("[data-ask-flash]")).toBeHidden();
  await expect(page.locator("[data-ask-type]")).toHaveCount(2);
  for (const cover of await page.locator("[data-ask-type]").all()) await expect(cover).toBeHidden();
  const width = (await ring.boundingBox())?.width;
  await box(page).press("End");
  await page.keyboard.type(" Again");
  await expect(lensCue(page)).toHaveCSS("visibility", "hidden");
  await expect(lensRound(page)).toHaveCSS("visibility", "visible");
  // The same lens: every label was measured with both texts
  expect((await ring.boundingBox())?.width).toBe(width);
  // A phone has no mouse: its lens holds the tapped track until the reader scrolls
  if (phone(page)) return;
  // Clicked again, the cue is back; a mouse that rests on another track takes it away
  await clickTrack(page, 0);
  await expect(lensCue(page)).toHaveCSS("visibility", "visible");
  const [x, y] = await trackMiddle(page, 5);
  await expect(async () => {
    await page.mouse.move(x, y, { steps: 4 });
    await expect(lensRound(page)).toHaveText(roundIs(6), { timeout: 1000 });
  }).toPass();
  await expect(lensCue(page)).toHaveCSS("visibility", "hidden");
  await expect(box(page)).toHaveValue("How did Russell win the 2026 Australian GP?");
  // Race week: the mouse leaving for the ask box doesn't send the lens back to the race while the question waits
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await clickTrack(page, 0);
  await expect(lensCue(page)).toHaveCSS("visibility", "visible");
  await box(page).hover();
  // Past the 1s after which the mouse leaving brings the parked race back
  await page.waitForTimeout(2000);
  await expect(lensRound(page)).toHaveText(roundIs(1));
  await expect(lensCue(page)).toHaveCSS("visibility", "visible");
});

test.describe("with motion, a click", () => {
  test.use({ reducedMotion: "no-preference" });

  test("a click flashes the lens's ring and the box's edge red at once and types its question in line by line, whole from the start", async ({
    page,
  }) => {
    await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
    // Past the opening: the lens is open (its ring at 90%)
    await expect
      .poll(() => page.locator("[data-lens-ring]").evaluate((el) => Number(getComputedStyle(el).opacity)), {
        timeout: 8000,
      })
      .toBeGreaterThan(0.8);
    await clickTrack(page, 0);
    await expect(page.locator("[data-ring-flash]")).toBeVisible();
    // The box's edge flashes with the ring: the same animation, started by the same click (the craft pass, round 3, B2)
    const flash = page.locator("[data-ask-flash]");
    await expect(flash).toBeVisible();
    expect(await flash.evaluate((el) => getComputedStyle(el).animationName)).toBe(
      await page.locator("[data-ring-flash]").evaluate((el) => getComputedStyle(el).animationName),
    );
    // One cover a line, the second line's once the first's is done (B3: one wipe across both read as a curtain)
    const covers = page.locator("[data-ask-type]");
    await expect(covers).toHaveCount(2);
    expect(await covers.evaluateAll((els) => els.map((el) => getComputedStyle(el).animationDelay))).toEqual(["0s", "0.2s"]);
    // What types in is a cover drawn off the words: the value is whole at once, so Enter mid-way asks all of it
    expect(await box(page).inputValue()).toBe("How did Russell win the 2026 Australian GP?");
  });
});

test("on a phone, a swipe right after a tap lets the lens go, so it follows the scroll again", async ({ page }) => {
  if (!phone(page)) return;
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await expect(lensRound(page)).toHaveText(roundIs(1));
  // Tap the third track down the column, then swipe at once: the finger drags, and the page scrolls within moments
  await clickTrack(page, 2);
  await expect(lensRound(page)).toHaveText(roundIs(3));
  await page.evaluate(() => {
    const at = (y: number) => [new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: y })];
    window.dispatchEvent(new TouchEvent("touchstart", { touches: at(600), bubbles: true }));
    window.dispatchEvent(new TouchEvent("touchmove", { touches: at(560), bubbles: true }));
    window.scrollBy(0, 2400);
  });
  // At rest, the lens is on a track the scroll reached, not the tapped one
  await expect(lensRound(page)).not.toHaveText(roundIs(3), { timeout: 4000 });
});

test("race week: a mouse that rests on another track and then leaves the map sends the lens back to the race", async ({
  page,
}) => {
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(lensRound(page)).toHaveText(roundIs(23));
  // A phone has no mouse: its lens stays on the race until the scroll or a tap moves it (the tests above)
  if (phone(page)) return;
  const [x, y] = await trackMiddle(page, 0);
  await page.mouse.move(x, y, { steps: 4 });
  await expect(lensRound(page)).toHaveText(roundIs(1));
  // Leave upwards to the top bar
  await page.mouse.move(x, 4, { steps: 4 });
  await expect(lensRound(page)).toHaveText(roundIs(23), { timeout: 6000 });
});

test("race week: a resize right after the mouse leaves still brings the lens back to the race", async ({ page }) => {
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(lensRound(page)).toHaveText(roundIs(23));
  if (phone(page)) return;
  const size = page.viewportSize() ?? { width: 1440, height: 900 };
  const [x, y] = await trackMiddle(page, 0);
  await page.mouse.move(x, y, { steps: 4 });
  await expect(lensRound(page)).toHaveText(roundIs(1));
  await page.mouse.move(x, 4, { steps: 2 });
  await page.setViewportSize({ width: size.width - 40, height: size.height });
  await expect(lensRound(page)).toHaveText(roundIs(23), { timeout: 6000 });
  await expectLabelClear(page);
});

test("race week: the keyboard leaving the map lets go of its track, so the lens goes back to the race", async ({
  page,
}) => {
  // Claude review (Dec 16): the keyboard's focus held the lens with nothing to let it go, so it never went back to the
  // race, and an empty Ask sent the last focused track's question
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(lensRound(page)).toHaveText(roundIs(23));
  // A phone's hold lasts till the reader scrolls, as a tap's does
  if (phone(page)) return;
  const offer = await box(page).getAttribute("placeholder");
  await page.getByRole("button", { name: /^Round 1, / }).focus();
  await expect(lensRound(page)).toHaveText(roundIs(1));
  await expect(box(page)).toHaveAttribute("placeholder", "How did Russell win the 2026 Australian GP?");
  // Out of the map backwards, past round 1
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("[data-map-field]"))).toBe(false);
  await expect(lensRound(page)).toHaveText(roundIs(23), { timeout: 6000 });
  await expect(box(page)).toHaveAttribute("placeholder", offer ?? "");
  // Enter on a track hands the focus to the ask box with its question: the lens stays on that track while the question
  // waits there unasked, as after a click
  await page.getByRole("button", { name: /^Round 1, / }).focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toBeFocused();
  // Past the 1s after which a let-go lens goes back to the race
  await page.waitForTimeout(2000);
  await expect(lensRound(page)).toHaveText(roundIs(1));
  await expect(lensCue(page)).toHaveCSS("visibility", "visible");
});

test("race week opens on the parked race, first in the column on a phone, and the ask box stays in view", async ({
  page,
}) => {
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(lensRound(page)).toHaveText(roundIs(23));
  await expect(label(page)).toBeInViewport();
  // On a phone the column scrolls under a sticky ask box; on a laptop the page fits the window
  await page.mouse.wheel(0, 1500);
  await expect(page.locator("#ask")).toBeInViewport();
});

test("the lens's label is always inside the lens, every line whole, at every width (his Dec 13 look)", async ({ page }) => {
  test.setTimeout(90_000);
  for (const [example, at] of STATES) {
    await open(page, example, at);
    await expect.poll(() => labelInLens(page)).toBe("inside");
    // Under the words a soft plate at every width: masked to fade out across the label's side padding and 6px past its
    // top and foot, no hard pad and no shadow (critic 4's L1 and L2), and on a phone, where the label sits on its own
    // lit track, 16px past the label all round (critic 5's #9: the neon stopped on its straight edges); the night with
    // the glass's light over it, that light the glass's size and in the glass's place, so the plate shows no box of its
    // own
    const plate = await label(page)
      .locator("[data-label-plate]")
      .evaluate((el) => {
        const p = el.getBoundingClientRect();
        const l = el.parentElement?.getBoundingClientRect() ?? p;
        const g = document.querySelector("[data-lens-glass]")?.getBoundingClientRect();
        const s = getComputedStyle(el);
        const edges = [l.top - p.top, p.bottom - l.bottom, l.left - p.left, p.right - l.right].map((d) => Math.round(d));
        // The first layer's (each is listed once a background layer, and both are set alike)
        const first = (v: string) => v.split(",")[0].trim();
        const [w, h] = first(s.backgroundSize).split(" ").map(parseFloat);
        const light = {
          size: Math.abs(w - (g?.width ?? 0)) < 1 && Math.abs(h - (g?.height ?? 0)) < 1,
          top: Math.abs(p.top + parseFloat(first(s.backgroundPositionY)) - (g?.top ?? 0)) < 1,
          middle:
            first(s.backgroundPositionX) === "50%" &&
            Math.abs(p.left + p.width / 2 - ((g?.left ?? 0) + (g?.width ?? 0) / 2)) < 1,
        };
        return {
          edges,
          shadow: s.boxShadow,
          mask: s.maskImage,
          composite: s.maskComposite,
          ground: s.backgroundColor,
          paint: s.backgroundImage.match(/radial-gradient/g)?.length ?? 0,
          light,
        };
      });
    expect(plate, example).toEqual({
      edges: phone(page) ? [16, 16, 16, 16] : [6, 6, 0, 0],
      shadow: "none",
      mask: expect.stringMatching(/^linear-gradient\(.+\), linear-gradient\(.+\)$/),
      // Listed once a mask layer
      composite: "intersect, intersect",
      ground: "rgb(13, 15, 19)",
      paint: 2,
      light: { size: true, top: true, middle: true },
    });
    // The race the page opens on too (race week's countdown, the podium after a race): beside its track, never on it
    if (!phone(page)) await expect.poll(() => labelOffTrack(page), { message: example }).toBe("clear");
  }
  // And for every track the keyboard reaches: the longest names, the podium
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  for (let round = 1; round <= 23; round++) {
    await page.getByRole("button", { name: new RegExp(`^Round ${round}, `) }).focus();
    await expect(lensRound(page)).toHaveText(roundIs(round));
    await expect.poll(() => labelInLens(page), { message: `round ${round}` }).toBe("inside");
    // On a laptop the label sits beside its track in the lens, never on it (the craft pass, round 2)
    if (!phone(page)) await expect.poll(() => labelOffTrack(page), { message: `round ${round}` }).toBe("clear");
  }
});

test("on the critic's laptop windows the lens holds its whole track, its label beside it, in every state", async ({
  page,
}) => {
  // The craft pass, round 2: the label's plate cut the lit track at 1910 and the MacBook sizes, and a lens slid in
  // from the window's edge lost its track at the rim. The keyboard lands the lens at once, so each track is quick;
  // 9 page loads and 207 tracks still need longer than a test's usual 30s
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  test.setTimeout(240_000);
  for (const size of [
    { width: 1910, height: 950 },
    { width: 1512, height: 982 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    for (const [example, at] of STATES) {
      await open(page, example, at);
      for (let round = 1; round <= 23; round++) {
        const where = `${size.width}x${size.height} ${example} round ${round}`;
        await page.getByRole("button", { name: new RegExp(`^Round ${round}, `) }).focus();
        await expect(lensRound(page)).toHaveText(roundIs(round));
        await expect.poll(() => labelInLens(page), { message: where }).toBe("inside");
        await expect.poll(() => labelOffTrack(page), { message: where }).toBe("clear");
      }
    }
  }
});

/** "inside" when every line of the lens's label sits within the lens's circle and the label shows. */
function labelInLens(page: Page) {
  return page.evaluate(() => {
    const label = document.querySelector<HTMLElement>("[data-lens-label]");
    const ring = document.querySelector<HTMLElement>("[data-lens-ring]");
    if (!label || !ring || getComputedStyle(label).opacity !== "1") return "no lens yet";
    const g = ring.getBoundingClientRect();
    const [cx, cy, r] = [g.left + g.width / 2, g.top + g.height / 2, (g.width - 10) / 2];
    const lines = Array.from(label.querySelectorAll<HTMLElement>(":scope > span, :scope > b, :scope > em, :scope > ol > li"));
    const out = lines.find((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      const t = range.getBoundingClientRect();
      return ![t.left, t.right].every((x) => [t.top, t.bottom].every((y) => Math.hypot(x - cx, y - cy) <= r + 1));
    });
    return lines.length && !out ? "inside" : `"${out?.textContent ?? ""}" outside the lens`;
  });
}

/**
 * "clear" when the track the lens is on is whole inside its circle and no line of its label overlaps the track's box
 * (as drawn in the lens, magnified), with 4px to spare.
 */
function labelOffTrack(page: Page) {
  return page.evaluate(() => {
    const label = document.querySelector<HTMLElement>("[data-lens-label]");
    const ring = document.querySelector<HTMLElement>("[data-lens-ring]");
    const lit = document.querySelector("[data-night][data-bright]");
    if (!label || !ring || !lit || getComputedStyle(label).opacity !== "1") return "no lens yet";
    const t = lit.getBoundingClientRect();
    const g = ring.getBoundingClientRect();
    const [cx, cy, r] = [g.left + g.width / 2, g.top + g.height / 2, (g.width - 10) / 2];
    if (![t.left, t.right].every((x) => [t.top, t.bottom].every((y) => Math.hypot(x - cx, y - cy) <= r + 1))) {
      return "the track reaches past the lens's edge";
    }
    const lines = Array.from(label.querySelectorAll<HTMLElement>(":scope > span, :scope > b, :scope > em, :scope > ol > li"));
    const on = lines.find((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      const b = range.getBoundingClientRect();
      return b.left < t.right && b.right > t.left && b.top < t.bottom + 4 && b.bottom > t.top - 4;
    });
    return on ? `"${on.textContent ?? ""}" on its track` : "clear";
  });
}

/** The lens's label is on screen and nothing covers it: not the ask box, not the headline's words. */
async function expectLabelClear(page: Page) {
  await expect.poll(() => label(page).evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await expect
    .poll(() =>
      label(page).evaluate((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) return "off screen";
        const h1 = document.querySelector("h1");
        const range = document.createRange();
        if (h1) range.selectNodeContents(h1);
        const over = [document.getElementById("ask")?.getBoundingClientRect(), h1 ? range.getBoundingClientRect() : undefined].find(
          (o) => o && o.width > 0 && o.top < r.bottom && o.bottom > r.top && o.left < r.right && o.right > r.left,
        );
        return over ? "covered" : "clear";
      }),
    )
    .toBe("clear");
}

// The craft pass, round 3 (S4): at 360x780 the first screen's lens ran 3px under the sticky ask box
test("on a short, narrow phone the first screen's lens keeps its 24px of air from the ask box", async ({ page }) => {
  if (!phone(page)) return;
  await page.setViewportSize({ width: 360, height: 780 });
  for (const [example, at] of [
    ["off-season-2026", "2026-12-13T18:00:00Z"],
    ["race-week-abu-dhabi", "2026-12-03T12:00:00Z"],
  ]) {
    await open(page, example, at);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const ring = document.querySelector("[data-lens-ring]")?.getBoundingClientRect();
          const box = document.getElementById("ask")?.getBoundingClientRect();
          return ring && box && ring.width > 0 ? Math.round(box.top - ring.bottom) : -1;
        }),
      )
      .toBeGreaterThanOrEqual(23);
    await expectLabelClear(page);
    await expect.poll(() => labelInLens(page)).toBe("inside");
  }
});

test("a parked race's label is in view and clear on arrival, on a tall and a shorter phone screen", async ({ page }) => {
  for (const height of phone(page) ? [900, 844, 740] : [page.viewportSize()?.height ?? 900]) {
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height });
    for (const [example, at] of [
      ["race-week-abu-dhabi", "2026-12-03T12:00:00Z"],
      ["after-race-abu-dhabi", "2026-12-07T12:00:00Z"],
    ]) {
      await open(page, example, at);
      await expectLabelClear(page);
      await expect.poll(() => labelInLens(page)).toBe("inside");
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

test("while the season loads the page's frame is up: the ask box takes a question and the map's place says so", async ({
  page,
}) => {
  const seen = watch(page);
  // The briefing never comes
  await page.route("**/api/v1/briefing**", () => new Promise(() => {}));
  await page.clock.setFixedTime(new Date("2026-12-13T18:00:00Z"));
  await page.goto("/");
  await expect(page.getByText("LOADING THE SEASON")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  await expect(box(page)).toBeVisible();
  // Plain words until the season is in, which an empty Ask doesn't send
  await expect(box(page)).toHaveAttribute("placeholder", "Ask anything about Formula 1");
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(box(page)).toBeFocused();
  await box(page).fill("Who won the 2026 title?");
  await expect(box(page)).toHaveValue("Who won the 2026 title?");
  expect(seen.chat).toEqual([]);
});

test("the season's own offer takes the plain words' place at once; a track the reader points at fades its question in", async ({
  page,
}) => {
  // The UI gate (Dec 16): on a slow load the season came in just as its check read the page, and caught the offer half
  // way through its fade, at 2.4:1. The fade is for what the reader points at
  await page.emulateMedia({ reducedMotion: "no-preference" });
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/v1/briefing**", async (route) => {
    await held;
    await route.fulfill({ path: path.join(API(), "briefing", "off-season-2026.json") });
  });
  await page.clock.setFixedTime(new Date("2026-12-13T18:00:00Z"));
  await page.goto("/");
  // The offer's line in the field, marked once the plain words' own fade is done: a new line wouldn't carry the mark
  const offer = page.locator("#ask span:has(> [data-field-text])");
  await expect(offer).toHaveText("Ask anything about Formula 1");
  await expect.poll(() => offer.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await offer.evaluate((el) => el.setAttribute("data-seen", ""));
  release();
  await expect(offer).toHaveText("How did Antonelli win the 2026 title?");
  expect(await offer.evaluate((el) => [el.hasAttribute("data-seen"), getComputedStyle(el).opacity])).toEqual([true, "1"]);
  // A track the keyboard points at: its question is a new line, which fades in (on a phone in short: the field holds
  // both copies, one hidden, so the words read are the ones shown)
  await page.getByRole("button", { name: /^Round 5, / }).focus();
  await expect(offer).toHaveText(
    phone(page) ? "How did Antonelli win the Canadian GP?" : "How did Antonelli win the 2026 Canadian GP?",
    { useInnerText: true },
  );
  expect(await offer.evaluate((el) => [el.hasAttribute("data-seen"), getComputedStyle(el).animationName])).toEqual([
    false,
    "ask-offer",
  ]);
});

test("a briefing that keeps failing shows its notice in the map's place, with the ask box still there", async ({
  page,
}) => {
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
  await page.clock.setFixedTime(new Date("2026-12-13T18:00:00Z"));
  await page.goto("/");
  await expect(page.getByTestId("data-link-down")).toBeVisible({ timeout: 15_000 });
  await expect(box(page)).toBeVisible();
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
  // With an answer open the field invites a follow-up, which an empty Ask doesn't send
  await expect(box(page)).toHaveAttribute("placeholder", "Ask a follow-up");
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(box(page)).toBeFocused();
  expect(asked).toHaveLength(1);
  await expect(page.locator("#ask").getByRole("link", { name: "Open the chat" })).toHaveAttribute("href", "/chat");
});

test("the engineer points back: an answer's races light their tracks as the rest fade, the lens goes to the first it names, and a race name sends it there", async ({
  page,
}) => {
  await page.route("**/api/v1/chat", (route) => {
    const said = "Norris took the Brazilian GP, and Verstappen won in Las Vegas.";
    const events = [{ type: "token", data: said }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await expect(page.locator("[data-lit]")).toHaveCount(0);
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  const vegas = page.getByRole("log", { name: "Answers" }).getByRole("button", { name: "Las Vegas" });
  await expect(vegas).toBeVisible();
  // Both races it names are lit on the map; "Norris" and "Verstappen" name none
  await expect(page.locator("[data-lit]")).toHaveCount(2);
  // ...and the champion's wins step back, so only the answer's races glow (the craft pass, round 3, S3), and every
  // track's rings and line fade back under them (critic 5's #3)
  await expect(page.locator("[data-wins]")).toHaveCSS("opacity", "0");
  await expect(page.locator("[data-day-tracks]")).toHaveCSS("opacity", "0.3");
  // Each in the page's own strokes: a thin glow in its race's colour under a heavier solid line, with no night
  // silhouette, blur or gradient under it (critic 4's L3: the old ones read as dark smudges)
  const looks = await page.locator("[data-lit]").evaluateAll((groups) =>
    groups.map((g) => ({
      filtered: g.matches("[filter]") || !!g.querySelector("[filter]"),
      uses: [...g.querySelectorAll("use")].map((u) => {
        const s = getComputedStyle(u);
        return { opacity: Number(s.strokeOpacity), width: parseFloat(s.strokeWidth), fill: s.fill, stroke: s.stroke };
      }),
    })),
  );
  for (const look of looks) {
    expect(look.filtered).toBe(false);
    expect(look.uses).toHaveLength(2);
    const [glow, line] = look.uses;
    expect(glow.opacity).toBeLessThan(0.5);
    expect(line.opacity).toBe(1);
    expect(glow.width).toBeGreaterThan(2 * line.width);
    for (const use of look.uses) expect([use.fill, use.stroke.includes("url(")]).toEqual(["none", false]);
  }
  await expect(page.locator("[data-map-field] filter, [data-map-field] radialGradient")).toHaveCount(0);
  if (phone(page)) {
    // Pointing at a race name sends the lens to its track, scrolled into view, and offers its question
    await vegas.click();
    await expect(lensRound(page)).toHaveText(roundIs(21));
    await expect(box(page)).toHaveAttribute("placeholder", "How did Verstappen win the 2026 Las Vegas GP?");
    await expect
      .poll(async () => {
        const [, y] = await trackMiddle(page, 20);
        const ask = await page.locator("#ask").boundingBox();
        return y > 0 && y < (ask?.y ?? 0);
      })
      .toBe(true);
  } else {
    // On a laptop the lens leaves the season's last race run (round 21, Las Vegas, where it rests in the test copy) for
    // the first race the answer names, the Brazilian GP, by itself (critic 5's #3: it labelled another race beside
    // the answer), and the field's offer stays a follow-up: the lens moving on its own points at nothing
    await expect(lensRound(page)).toHaveText(roundIs(20));
    await expect(box(page)).toHaveAttribute("placeholder", "Ask a follow-up");
    // Pointing at another race name sends it there and offers that race's question
    await vegas.hover();
    await expect(lensRound(page)).toHaveText(roundIs(21));
    await expect(box(page)).toHaveAttribute("placeholder", "How did Verstappen win the 2026 Las Vegas GP?");
    // Leaving it lets the lens go back to the answer's first race: the field invites a follow-up again
    await page.mouse.move(5, 5);
    await expect(box(page)).toHaveAttribute("placeholder", "Ask a follow-up");
    await expect(lensRound(page)).toHaveText(roundIs(20));
  }
  // Put away, the answer takes its lit races with it: the tracks and the champion's wins come back
  await page.getByRole("button", { name: "Hide the answer" }).click();
  await expect(page.locator("[data-lit]")).toHaveCount(0);
  await expect(page.locator("[data-wins]")).toHaveCSS("opacity", "1");
  await expect(page.locator("[data-day-tracks]")).toHaveCSS("opacity", "1");
});

test("race week: an open answer's first race takes the lens from the parked race, which comes back once the answer goes", async ({
  page,
}) => {
  await page.route("**/api/v1/chat", (route) => {
    const said = "Norris took the Brazilian GP, and Verstappen won in Las Vegas.";
    const events = [{ type: "token", data: said }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await open(page, "race-week-abu-dhabi", "2026-12-03T12:00:00Z");
  await expect(lensRound(page)).toHaveText(roundIs(23));
  // A phone's lens follows the scroll and the reader's taps, never an answer by itself (the tests above)
  if (phone(page)) return;
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("log", { name: "Answers" }).getByRole("button", { name: "Brazilian GP" })).toBeVisible();
  // The page's own lock on the race gives way to the answer, as the tour does in the off-season (Claude review, Dec 17)
  await expect(lensRound(page)).toHaveText(roundIs(20));
  // Put away, the answer lets the lens go back to the race
  await page.getByRole("button", { name: "Hide the answer" }).click();
  await expect(lensRound(page)).toHaveText(roundIs(23), { timeout: 6000 });
});

test("the ask box offers the question of the track the mouse rests on, and its own once the mouse leaves", async ({
  page,
}) => {
  if (phone(page)) return;
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const own = "How did Antonelli win the 2026 title?";
  await expect(box(page)).toHaveAttribute("placeholder", own);
  const [x, y] = await trackMiddle(page, 0);
  await page.mouse.move(x, y, { steps: 4 });
  await expect(box(page)).toHaveAttribute("placeholder", "How did Russell win the 2026 Australian GP?");
  // Up off the map (the first row's track): the lens goes back and so does the offer
  await page.mouse.move(x, 2, { steps: 4 });
  await expect(box(page)).toHaveAttribute("placeholder", own);
});

// The craft pass, round 2 (U2): the headline's descenders hit its second line's capitals at 0.84, a chalk stroke
// notched them, and the line under it sat 3 to 4px below them
test("the headline: leading 0.94 in plain ink, its line 16 to 20px under its descenders (from 1100px in the ask box), wrapped pretty", async ({
  page,
}) => {
  const wide = (page.viewportSize()?.width ?? 0) >= 1100;
  for (const [example, at] of STATES) {
    await open(page, example, at);
    const m = await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      // The line's words as laid out: the text of the room its shown copy keeps, after the radio chip (U3: each copy's
      // first span is its sr-only text, a 1px box that isn't where the words are). Under the headline, or from 1100px
      // in the ask box (the craft pass, round 3, S1)
      const room = [...document.querySelectorAll("[data-line-sizer]")].find((s) => s.getClientRects().length > 0);
      const p = room?.closest("p");
      const shown = room?.lastChild;
      if (!h1 || !p || !shown) return null;
      const box = document.getElementById("ask");
      const field = box?.querySelector("textarea");
      const r = document.createRange();
      r.selectNodeContents(h1);
      // The last line's text box ends at its baseline + 0.2em, the descenders' line
      const descenders = [...r.getClientRects()].at(-1)?.bottom ?? 0;
      r.selectNodeContents(shown);
      const [hs, ps] = [getComputedStyle(h1), getComputedStyle(p)];
      // Barlow's capitals start 0.3em under its text box's top
      const caps = (r.getClientRects()[0]?.top ?? 0) + 0.3 * parseFloat(ps.fontSize);
      return {
        gap: caps - descenders,
        // In the box: between its header and its field
        inBox: !!box?.contains(p) && p.getBoundingClientRect().bottom <= (field?.getBoundingClientRect().top ?? 0),
        leading: parseFloat(hs.lineHeight) / parseFloat(hs.fontSize),
        strokes: [hs, ps].map((s) => s.getPropertyValue("-webkit-text-stroke-width")),
        wrap: ps.getPropertyValue("text-wrap-style") || ps.getPropertyValue("text-wrap"),
      };
    });
    if (wide) {
      expect(m?.inBox, example).toBe(true);
    } else {
      expect(m?.inBox, example).toBe(false);
      expect(m?.gap, example).toBeGreaterThanOrEqual(16);
      expect(m?.gap, example).toBeLessThanOrEqual(20);
    }
    expect(m?.leading).toBeCloseTo(0.94, 2);
    expect(m?.strokes).toEqual(["0px", "0px"]);
    expect(m?.wrap).toContain("pretty");
  }
});

// A race's question wraps to two lines, so a field sized by its words grew the box 25px under a moving lens (B3), and
// a one-line field left a notch beside the taller Ask (L6)
test("the ask box's field is two lines tall whatever it offers, and Ask is as tall as the field", async ({ page }) => {
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const sizes = () =>
    page.locator("#ask").evaluate((el) => {
      const input = el.querySelector("textarea");
      const ask = el.querySelector('button[type="submit"]');
      if (!input || !ask) return null;
      return {
        box: el.getBoundingClientRect().height,
        field: input.getBoundingClientRect().height,
        twoLines: 2 * parseFloat(getComputedStyle(input).lineHeight) + 30,
        ask: ask.getBoundingClientRect().height,
      };
    });
  const rest = await sizes();
  expect(rest?.field).toBeCloseTo(rest?.twoLines ?? 0, 0);
  expect(rest?.ask).toBeCloseTo(rest?.field ?? 0, 0);
  // What the field shows sits level with Ask's word: one line on the field's middle, two filling it from its top (the
  // craft pass, round 3, L5: a one-line offer sat 13px above Ask's word)
  const level = () =>
    page.locator("#ask").evaluate((el) => {
      const text = el.querySelector("[data-field-text]");
      const word = el.querySelector('button[type="submit"] > span > span');
      const input = el.querySelector("textarea");
      if (!text || !word || !input) return null;
      const rects = [...text.getClientRects()].filter((r) => r.width > 1);
      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const w = word.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(input).lineHeight);
      return {
        lines: new Set(rects.map((r) => Math.round(r.top))).size,
        off: Math.abs((top + bottom) / 2 - (w.top + w.height / 2)),
        // The field's own text sits where the mirror's does: one line half a line lower
        pad: Math.round(parseFloat(getComputedStyle(input).paddingTop) - 15),
        half: Math.round(lh / 2),
      };
    });
  const check = async () => {
    await expect.poll(async () => (await level())?.off ?? 99).toBeLessThan(2);
    const m = await level();
    expect(m?.pad).toBe(m?.lines === 1 ? m.half : 0);
  };
  await check();
  if (phone(page)) return;
  // Round 1's question, its race named as the lens names it: one line in the box from 1100px (critic 5's #16: "…Grand /
  // Prix?" left its last word alone on a second line); the box keeps its height
  const [x, y] = await trackMiddle(page, 0);
  await page.mouse.move(x, y, { steps: 4 });
  await expect(box(page)).toHaveAttribute("placeholder", "How did Russell win the 2026 Australian GP?");
  expect((await sizes())?.box).toBeCloseTo(rest?.box ?? 0, 0);
  await check();
  if ((page.viewportSize()?.width ?? 0) >= 1100) expect((await level())?.lines).toBe(1);
  // The longest, round 16's, may take two lines: the box keeps its height, and the field and its mirror wrap pretty,
  // so a second line never holds one word alone
  const [x16, y16] = await trackMiddle(page, 15);
  await page.mouse.move(x16, y16, { steps: 4 });
  await expect(box(page)).toHaveAttribute("placeholder", "How did Verstappen win the 2026 Bahrain GP in Malaysia?");
  expect((await sizes())?.box).toBeCloseTo(rest?.box ?? 0, 0);
  await check();
  const wraps = await page.locator("#ask").evaluate((el) =>
    [el.querySelector("textarea"), el.querySelector("[data-field-text]")].map((e) => {
      const s = e ? getComputedStyle(e) : null;
      return s ? s.getPropertyValue("text-wrap-style") || s.getPropertyValue("text-wrap") : "";
    }),
  );
  expect(wraps).toEqual(["pretty", "pretty"]);
});

// Critic 4 (L5): at 360px race week's question took three lines, the third cut by the clamp's ellipsis. On a phone the
// field offers a race's question in short; its placeholder (what a screen reader hears) and an empty Ask keep it whole
test("on a phone the field offers a race's question in short, in two lines at 360px, and an empty Ask sends it whole", async ({
  page,
}) => {
  if (!phone(page)) return;
  const asked: { message?: string }[] = [];
  await page.route("**/api/v1/chat", (route) => {
    asked.push(route.request().postDataJSON() as { message?: string });
    const events = [{ type: "token", data: "Verstappen needs only to finish." }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await page.setViewportSize({ width: 360, height: 780 });
  const offer = page.locator("#ask [data-field-text]");
  // Every line the offer takes, a third the clamp hides included
  const lines = () =>
    offer.evaluate((el) => new Set([...el.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top))).size);
  const states = [
    ["after-race-abu-dhabi", "2026-12-07T12:00:00Z", "How did Verstappen win the 2026 Abu Dhabi GP?", "How did Verstappen win the Abu Dhabi GP?"],
    ["race-week-abu-dhabi", "2026-12-03T12:00:00Z", "What should I know before the 2026 Abu Dhabi GP?", "What should I know before the Abu Dhabi GP?"],
  ] as const;
  for (const [example, at, whole, short] of states) {
    await open(page, example, at);
    await expect(box(page)).toHaveAttribute("placeholder", whole);
    await expect(offer).toHaveText(short, { useInnerText: true });
    await expect.poll(lines, { message: example }).toBeLessThanOrEqual(2);
  }
  // Race week's empty Ask sends the question whole: its year says which Abu Dhabi GP
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]?.message).toBe("What should I know before the 2026 Abu Dhabi GP?");
});

// The craft pass, round 3 (L5): while an answer came, Ask went dark on the dark box and read as gone
test("while an answer comes, Ask stays red and carries the engineer's equalizer, keeping its name and width", async ({
  page,
}) => {
  await page.route("**/api/v1/chat", () => new Promise(() => {}));
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const ask = page.locator("#ask").getByRole("button", { name: "Ask" });
  const width = (await ask.boundingBox())?.width ?? 0;
  await ask.click();
  await expect(ask).toHaveAttribute("aria-disabled", "true");
  await expect(ask.locator("svg")).toBeVisible();
  await expect(ask.locator(":scope > span")).toHaveCSS("background-color", "rgb(217, 0, 27)");
  expect((await ask.boundingBox())?.width).toBeCloseTo(width, 0);
});

// The answer's Hide sat up to 425px from the question it closes (L9), and a two-line question left about four lines
// of answer at 1440 (S3). Round 3 (S2): the answer landed on the light page, away from the box it was asked in, so it
// opens on the box's dark material, butting the box, at 18px (about six lines at 1440)
// The craft pass, round 3 (U5): with an answer open beside it, the box's line room read as a dead band
test("on a laptop, while an answer is open, a quieter line in the box says what's next, at the foot of the line's room", async ({
  page,
}) => {
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  await longAnswers(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const box = page.locator("#ask");
  const next = box.locator("[data-follow-up]");
  await expect(next).toHaveCount(0);
  const before = await box.evaluate((b) => b.getBoundingClientRect().height);
  await box.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("the last stint");
  await expect(next).toBeVisible();
  // A copy for each kind of pointer, one shown: "click" where the reader points
  await expect(next.locator("span:visible")).toHaveText("Ask me more, or click another track.");
  const m = await box.evaluate((b) => {
    // The line's room (kept unseen) and the follow-up's shown words, as laid out
    const room = [...b.querySelectorAll("[data-line-sizer]")].find((s) => s.getClientRects().length > 0);
    const shown = [...b.querySelectorAll("[data-follow-up] > span")].find((s) => s.getClientRects().length > 0);
    const next = b.querySelector("[data-follow-up]");
    if (!room || !shown || !next) return null;
    const lines = (n: Node) => {
      const r = document.createRange();
      r.selectNodeContents(n);
      return [...r.getClientRects()].filter((x) => x.width > 1);
    };
    const [said, held] = [lines(shown), lines(room)];
    const roomBox = next.parentElement?.getBoundingClientRect();
    return {
      lines: new Set(said.map((x) => Math.round(x.top))).size,
      // The words' foot against the room's last line's foot, and the line's box against the room's
      foot: Math.max(...said.map((x) => x.bottom)) - Math.max(...held.map((x) => x.bottom)),
      boxFoot: next.getBoundingClientRect().bottom - (roomBox?.bottom ?? 0),
      sizes: [parseFloat(getComputedStyle(shown).fontSize), parseFloat(getComputedStyle(room).fontSize)],
      room: getComputedStyle(room).visibility,
      height: b.getBoundingClientRect().height,
    };
  });
  // Round 5: one smaller line at the foot of the room, just over the field it invites (level with the answer's first
  // line, it read as a second answer)
  expect(m?.lines).toBe(1);
  expect(Math.abs(m?.boxFoot ?? 99)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(m?.foot ?? 99)).toBeLessThanOrEqual(1);
  expect(m?.sizes[0]).toBe(17);
  expect(m?.sizes[0]).toBeLessThan(m?.sizes[1] ?? 0);
  expect(m?.room).toBe("hidden");
  expect(Math.abs((m?.height ?? 0) - before)).toBeLessThanOrEqual(0.5);
  // Hide brings the engineer's line back
  await page.getByRole("button", { name: "Hide the answer" }).click();
  await expect(next).toHaveCount(0);
  await expect(box.locator("[data-line-sizer]:visible")).toHaveCount(1);
});

// The craft pass, round 3 (U5): the invitation names the parked race, and U1 sized the box for a two-line line (a
// third would take the map's room)
test("in the ask box the engineer's line is two lines at most at every laptop size, in every state", async ({ page }) => {
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  const lines = () =>
    page.locator("#ask").evaluate((b) => {
      const room = [...b.querySelectorAll("[data-line-sizer]")].find((s) => s.getClientRects().length > 0);
      if (!room) return 0;
      const r = document.createRange();
      r.selectNodeContents(room);
      return new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size;
    });
  const final = "**/api/v1/seasons/2026/races**";
  for (const [width, height] of [[1280, 720], [1440, 900], [1910, 950]] as const) {
    await page.setViewportSize({ width, height });
    for (const [example, at] of STATES) {
      await open(page, example, at);
      const n = await lines();
      expect([n > 0, n <= 2], `${example} at ${width}x${height}: ${n} lines`).toEqual([true, true]);
    }
    // The off-season on the final calendar asks how each race was won, its longest invitation
    await page.route(final, (route) => route.fulfill({ path: path.join(API(), "seasons-2026-races-final.json") }));
    await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
    await expect(line(page)).toContainText("how that race was won.");
    const n = await lines();
    expect([n > 0, n <= 2], `the final calendar at ${width}x${height}: ${n} lines`).toEqual([true, true]);
    await page.unroute(final);
  }
});

test("on a laptop the answer opens on the box's dark material beside it: its question on one line where it fits, Hide at its zone's top right, at speech size", async ({
  page,
}) => {
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  await longAnswers(page);
  // Race week's question is the longest the fixtures offer. Since round 5 the surface ends at the box centred with the
  // headline (his pick (a): 591px wide in race week at 1440), so it takes two lines, the most DESIGN.md allows; after a
  // race the question fits one line. The answer is long, so the surface reaches the page's foot (his pick, round 5:
  // (b2)) and shows at least 6 lines at speech size under a two-line question, 6.5 under one
  for (const [example, at, most, least] of [
    ["race-week-abu-dhabi", "2026-12-03T12:00:00Z", 2.5, 6],
    ["after-race-abu-dhabi", "2026-12-07T12:00:00Z", 1.5, 6.5],
  ] as const) {
    await open(page, example, at);
    await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
    const answers = page.getByRole("log", { name: "Answers" });
    await expect(answers).toContainText("the last stint");
    // The headline's room is kept unseen under the answer, and the engineer's line with it (reduced motion included)
    await expect(page.locator("h1")).toBeHidden();
    await expect(page.locator("[data-line-sizer]:visible, [data-line-over]:visible")).toHaveCount(0);
    // Measured once the long answer's surface has reached the band's foot: reduced motion's 0.01ms transition still
    // shows the old bottom in the frame the surface is marked tall (the UI gate, Dec 17: 5.3 lines read a frame early)
    await expect
      .poll(async () => {
        const f = await answerFoot(page);
        return !!f && f.tall && Math.abs(f.bandBottom - (f.surface[3] ?? 0)) <= 0.5;
      }, { message: example })
      .toBe(true);
    const m = await answers.evaluate((log) => {
      const h2 = log.querySelector("h2");
      const hide = log.querySelector('[aria-label="Hide the answer"]');
      const scroller = log.querySelector<HTMLElement>("[data-more]");
      const p = scroller?.querySelector("p");
      const surface = log.closest("[data-answer-surface]");
      const box = document.getElementById("ask");
      const band = document.querySelector("[data-words]");
      if (!h2 || !hide || !scroller || !p || !surface || !box || !band) return null;
      const [q, x] = [h2.getBoundingClientRect(), hide.getBoundingClientRect()];
      const [s, b, w] = [surface.getBoundingClientRect(), box.getBoundingClientRect(), band.getBoundingClientRect()];
      const ps = getComputedStyle(p);
      const bandLeft = w.left + parseFloat(getComputedStyle(band).paddingLeft);
      return {
        // Hide in the surface's top right corner, the question's row level with it
        hide: [s.right - x.right, x.top - s.top],
        hideTop: x.top - q.top,
        questionLines: q.height / parseFloat(getComputedStyle(h2).fontSize),
        size: parseFloat(ps.fontSize),
        speech: Math.min(22, Math.max(18, innerWidth * 0.0139)),
        // The text's column: 60 of its own zeros wide at most (60ch in the answer's size, not the page's 16px)
        measure: (() => {
          const col = p.parentElement;
          if (!col) return 0;
          const zero = document.createElement("span");
          zero.textContent = "0";
          col.append(zero);
          const w = zero.getBoundingClientRect().width;
          zero.remove();
          return parseFloat(getComputedStyle(col).maxWidth) / w;
        })(),
        leading: parseFloat(ps.lineHeight) / parseFloat(ps.fontSize),
        lines: scroller.clientHeight / parseFloat(ps.lineHeight),
        // The surface butts the box, in its colour: one dark band from the band's left edge (his pick, round 5: the
        // box stays where it is, centred with the headline, and the answer takes the band left of it), reaching the
        // band's bottom edge while the answer is long
        seam: [b.left - s.right, b.top - s.top, w.bottom - s.bottom, s.left - bandLeft],
        colours: [getComputedStyle(surface).backgroundColor, getComputedStyle(box).backgroundColor],
        text: [getComputedStyle(h2).color, ps.color],
      };
    });
    // Hide's 44px target reaches 10px into the surface's padding on its right and sits 8px from its top
    expect(m?.hide[0]).toBeGreaterThanOrEqual(0);
    expect(m?.hide[0]).toBeLessThanOrEqual(12);
    expect(m?.hide[1]).toBeGreaterThanOrEqual(0);
    expect(m?.hide[1]).toBeLessThanOrEqual(12);
    expect(m?.hideTop).toBeLessThanOrEqual(0);
    expect(m?.questionLines, example).toBeLessThan(most);
    // 20px at 1440 (the clamp: 18px up to 1295px wide, 22 from 1583)
    expect(Math.abs((m?.size ?? 0) - (m?.speech ?? 99))).toBeLessThanOrEqual(0.05);
    expect(m?.size ?? 0).toBeGreaterThan(19.9);
    expect(m?.measure ?? 0).toBeCloseTo(60, 0);
    expect(m?.leading).toBeCloseTo(1.5, 2);
    expect(m?.lines, example).toBeGreaterThanOrEqual(least);
    for (const gap of m?.seam ?? [1]) expect(Math.abs(gap), example).toBeLessThanOrEqual(0.5);
    expect(m?.colours[0]).toBe(m?.colours[1]);
    // White question, light answer on the dark
    expect(m?.text).toEqual(["rgb(255, 255, 255)", "rgb(244, 245, 247)"]);
    // The next state's page starts without this thread (the homepage keeps it for the tab)
    await page.evaluate(() => sessionStorage.clear());
  }
});

// B8: a phone's tap holds its track, and a laptop's mouse may rest on the track it clicked, so the field offered the
// question just answered
test("after an answer the field invites a follow-up, even with the asked race's track still pointed at", async ({
  page,
}) => {
  await page.route("**/api/v1/chat", (route) => {
    const events = [{ type: "token", data: "He won it on the last stint." }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  // A tap holds the track on a phone; on a laptop the mouse rests on it
  await clickTrack(page, 4);
  const asked = await box(page).inputValue();
  await expect(box(page)).toHaveAttribute("placeholder", asked);
  await box(page).press("Enter");
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("He won it on the last stint.");
  // Still pointed at, and not offered again; asked, the label's round is back in place of "↵ Enter to ask"
  await expect(lensRound(page)).toHaveText(roundIs(5));
  await expect(lensCue(page)).toHaveCSS("visibility", "hidden");
  await expect(box(page)).toHaveAttribute("placeholder", "Ask a follow-up");
});

// The craft pass, round 5 (his pick, Dec 16, "B centred"): from 1100px the headline sits beside the ask box as one unit,
// its words ending 48px from the box and its capitals level with the box's top, and the unit is centred in the band
// under the map, so the blank paper splits evenly on both sides. Under 1100px the headline is over the box, as before
test("from 1100px the headline and the ask box are one unit, centred under the map; under it, the headline over the box", async ({
  page,
}) => {
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  test.setTimeout(90_000);
  const unit = () =>
    page.evaluate(() => {
      const h1 = document.querySelector("h1");
      const box = document.getElementById("ask");
      const band = document.querySelector<HTMLElement>("[data-words]");
      const ctx = document.createElement("canvas").getContext("2d");
      if (!h1 || !box || !band || !ctx) return null;
      const r = document.createRange();
      r.selectNodeContents(h1);
      const words = r.getBoundingClientRect();
      // Where the capitals start, as the lens measures it (season-map.tsx, capInset)
      const hs = getComputedStyle(h1);
      ctx.font = `${hs.fontStyle} ${hs.fontWeight} ${hs.fontSize} ${hs.fontFamily}`;
      const m = ctx.measureText("H");
      const caps = words.top + Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent);
      const [b, g, bs] = [box.getBoundingClientRect(), band.getBoundingClientRect(), getComputedStyle(band)];
      return {
        gap: b.left - words.right,
        caps: caps - b.top,
        blank: [words.left - (g.left + parseFloat(bs.paddingLeft)), g.right - parseFloat(bs.paddingRight) - b.right],
        // The h1's own box past its longer line (a wrapped h1 kept its whole 8em)
        spare: h1.getBoundingClientRect().width - words.width,
        lines: new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size,
      };
    });
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    for (const [example, at] of STATES) {
      await open(page, example, at);
      const where = `${size.width}x${size.height} ${example}`;
      const m = await unit();
      expect(m, where).not.toBeNull();
      expect(Math.abs((m?.gap ?? 0) - 48), `${where}: ${m?.gap}px to the box`).toBeLessThanOrEqual(1);
      expect(Math.abs(m?.caps ?? 99), `${where}: capitals ${m?.caps}px off the box's top`).toBeLessThanOrEqual(2);
      const [left, right] = m?.blank ?? [0, 99];
      expect(Math.abs(left - right), `${where}: ${left}px blank left, ${right}px right`).toBeLessThanOrEqual(1);
      expect(m?.spare, where).toBeLessThanOrEqual(1);
      expect(m?.lines, where).toBe(2);
    }
  }
  // Under 1100px, as before: the headline and the box on the band's left edge, the box under it, the band's width
  for (const width of [1099, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
    const m = await page.evaluate(() => {
      const h1 = document.querySelector("h1")?.getBoundingClientRect();
      const box = document.getElementById("ask")?.getBoundingClientRect();
      if (!h1 || !box) return null;
      return { h1: h1.left, left: box.left, right: document.documentElement.clientWidth - box.right, under: box.top >= h1.bottom };
    });
    expect(m, `${width}`).toEqual({ h1: 40, left: 40, right: 40, under: true });
  }
});

// Round 5: the box's place depends on the headline's width, which comes with the season; its room while the season
// loads holds the off-season headline's, so in the off-season the box doesn't move when the words come
test("from 1100px, while the season loads, the ask box already sits where the off-season keeps it", async ({ page }) => {
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    await page.route("**/api/v1/briefing**", async (route) => {
      await held;
      await route.fulfill({ path: path.join(API(), "briefing", "off-season-2026.json") });
    });
    await page.clock.setFixedTime(new Date("2026-12-13T18:00:00Z"));
    await page.goto("/");
    await expect(page.getByText("LOADING THE SEASON")).toBeVisible();
    const left = () => page.locator("#ask").evaluate((el) => el.getBoundingClientRect().left);
    const loading = await left();
    release();
    await expect(page.locator("[data-map-field] svg").first()).toBeVisible();
    await expect(page.locator("h1")).toBeVisible();
    const loaded = await left();
    expect(Math.abs(loaded - loading), `${size.width}: ${loading}px while loading, ${loaded}px after`).toBeLessThanOrEqual(1);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

// On a wide window a one-line headline left its room's other line empty over it; from 1100px each is split in two
test("on a wide laptop every fixture headline fills its room's two lines", async ({ page }) => {
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  await page.setViewportSize({ width: 1910, height: 950 });
  for (const [example, at] of STATES) {
    await open(page, example, at);
    const lines = await page.locator("h1").evaluate((h1) => {
      const r = document.createRange();
      r.selectNodeContents(h1);
      return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size;
    });
    expect(lines, example).toBe(2);
  }
});

// Round 5's guidelines review: the fixtures' headlines are everyday ones, and race week's two longest wordings ("checking
// for the latest.", "the result is coming in.") wrapped at the headline's old 8em for a long place. At most 8.75em wide,
// every race-week headline the calendar can make is set in two lines from 1280px; under it those two can take three.
// At no laptop size is one taller than the ask box, so the band under the map keeps its height when the briefing turns
// (a taller band re-fit the map mid-visit and sent the lens home)
test("every race-week headline the calendar can make keeps the band's height, in two lines from 1280px", async ({
  page,
}) => {
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  test.setTimeout(90_000);
  const races: { name: string }[] = JSON.parse(readFileSync(path.join(API(), "seasons-2026-races.json"), "utf8"));
  // Saudi Arabia's race isn't on the saved calendar, and its place is one of the longest
  const titles = [...races.map((r) => r.name), "Saudi Arabian Grand Prix"];
  const picture = (raceStartText: string) => ({
    kind: "sessions" as const,
    title: "",
    circuit: "",
    raceStart: "",
    raceStartText,
    sessions: [],
  });
  // The countdown on a Saturday, a Sunday or with no day, the race under way, its result due, a briefing past its time
  const wordings = [
    { phase: "countdown", stale: false, day: "Sat 5 Dec", long: false },
    { phase: "countdown", stale: false, day: "Sun 6 Dec", long: false },
    { phase: "countdown", stale: false, day: "", long: false },
    { phase: "under_way", stale: false, day: "", long: false },
    { phase: "results_soon", stale: false, day: "", long: true },
    { phase: "countdown", stale: true, day: "", long: true },
  ] as const;
  const heads = titles.flatMap((title) =>
    wordings.map((w) => {
      const { headline } = mapWords({
        state: { kind: "week", season: 2026, circuit: "", raceStart: "", phase: w.phase, stale: w.stale },
        briefing: { title, eyebrow: "", picture: picture(w.day) },
        season: 2026,
        parked: null,
      });
      return { lines: headlineLines(headline), long: w.long };
    }),
  );
  for (const size of [
    { width: 1100, height: 800 },
    { width: 1200, height: 800 },
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
    { width: 1570, height: 900 },
    { width: 1910, height: 950 },
  ]) {
    await page.setViewportSize(size);
    await open(page, ...STATES[1]);
    // Each headline set in the page's own h1 as the page sets it, then the page's own words put back
    const set = await page.locator("h1").evaluate(
      (h1, all) => {
        const span = h1.firstElementChild;
        const band = document.querySelector("[data-words]");
        if (!span || !band) return [];
        const height = () => band.getBoundingClientRect().height;
        const before = height();
        const kept = [...span.childNodes];
        const out = all.map(([a, b]) => {
          const br = document.createElement("br");
          br.className = "hidden min-[1100px]:inline";
          span.replaceChildren(...(b ? [`${a} `, br, b] : [a]));
          const r = document.createRange();
          r.selectNodeContents(h1);
          return {
            text: b ? `${a} / ${b}` : a,
            lines: new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size,
            grew: height() - before,
          };
        });
        span.replaceChildren(...kept);
        return out;
      },
      heads.map((h) => h.lines),
    );
    const where = `${size.width}x${size.height}`;
    expect(set.length, where).toBe(heads.length);
    set.forEach((m, i) => {
      expect(m.grew, `${where} "${m.text}": the band grew ${m.grew}px`).toBeLessThanOrEqual(0.5);
      if (size.width >= 1280 || !heads[i].long) expect(m.lines, `${where} "${m.text}"`).toBe(2);
    });
  }
});

// The craft pass, round 2 (U3): the engineer opens the page. The line under the headline is the briefing's first line
// that doesn't repeat the headline, then an invitation; it types in from 1.4s as the races its driver won light, and
// the lens opens 300ms after it ends, or at once where the reader points. Under reduced motion it's all there at once

// :visible keeps the 1px clipped sr-only copy (Playwright checks size and visibility, not clips), not the hidden one
const line = (page: Page) => page.locator("[data-line]:visible");
/** The races the line's driver won, on the day map. */
const wins = (page: Page) => page.locator("[data-win]");
/** The invitation's verb: a phone's copy says Tap. */
const tap = (page: Page) => (phone(page) ? "Tap" : "Click");

test("the engineer's line: the briefing's call and the invitation, whole at once, and its driver's wins lit", async ({
  page,
}) => {
  // The stock calendar predates Qatar (rounds 22 and 23 not run): Antonelli has 9 wins on it. The invitation says what
  // a click asks (the craft pass, round 3, S5): with no race parked and one still to come, about that race; in race
  // week and after a race it names the parked race, as the field's offer does (after a race, Abu Dhabi takes its
  // winner from the podium)
  const invitation: Record<(typeof STATES)[number][0], string> = {
    "off-season-2026": "any track to ask me about that race.",
    "race-week-abu-dhabi": "the Abu Dhabi GP to ask me what to expect.",
    "after-race-abu-dhabi": "the Abu Dhabi GP to ask me how it was won.",
  };
  const antonelli = json<SavedRace[]>("seasons-2026-races.json")
    .filter((r) => r.winner?.surname === "Antonelli")
    .map((r) => r.round);
  expect(antonelli).toEqual([2, 3, 4, 5, 6, 10, 13, 14, 18]);
  for (const [example, at] of STATES) {
    await open(page, example, at);
    // The briefing's first line that doesn't repeat the headline (race week's RACE WEEK line does); it names him
    const call = json<SavedBriefing>(`briefing/${example}.json`).lines.find((l) => l.tag !== "RACE WEEK")?.call ?? "";
    expect(call, example).toContain("Antonelli");
    await expect(line(page), example).toHaveText(`${call} ${tap(page)} ${invitation[example]}`);
    // Whole from the first paint (the suite runs under reduced motion): the copy that holds the line's room shows, and
    // nothing types over it
    const sizer = page.locator("[data-line-sizer]:visible");
    await expect(sizer, example).toHaveCSS("visibility", "visible", { timeout: 400 });
    await expect(page.locator("[data-line-over]:visible"), example).toHaveCount(0);
    const rounds = () => wins(page).evaluateAll((gs) => gs.map((g) => Number(g.getAttribute("data-win"))));
    await expect.poll(rounds, { message: example }).toEqual(antonelli);
    await expect(wins(page).last(), example).toHaveCSS("opacity", "1", { timeout: 400 });
  }
});

/**
 * The off-season on a calendar with every race run (so the invitation asks how each was won, and Antonelli has 10
 * wins), on a paused clock as the craft pass's captures run it: the page's time moves only when the test runs it, from
 * the moment the map appears (its entrance, the line's typing included, counts from there).
 */
async function load(page: Page) {
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", "off-season-2026.json") }),
  );
  await page.route("**/api/v1/seasons/2026/races**", (route) =>
    route.fulfill({ path: path.join(API(), "seasons-2026-races-final.json") }),
  );
  const t0 = new Date("2026-12-13T18:00:00Z").getTime();
  await page.clock.install({ time: t0 });
  await page.clock.pauseAt(t0 + 1000);
  await page.goto("/");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // The data comes over the network and the page hears of it on timers: a millisecond at a time until the map is up
  const svg = page.locator("[data-map-field] svg");
  for (let i = 0; i < 200 && !(await svg.count()); i++) {
    await page.waitForTimeout(25);
    await page.clock.runFor(1);
  }
  await expect(svg.first()).toBeVisible();
}

/** One frame of the opening, as the page shows it. */
interface Frame {
  /** The typed copy's radio chip's opacity: 0 until the first word; null from 1100px, where the line sits in the ask box
   * under the box's own chip. */
  chip: number | null;
  /** How much of the line has typed in, in the copy that shows, and its whole length. */
  typed: number;
  full: number;
  /** The rounds lit as the line's driver's wins. */
  on: number[];
  /** The lens's ring's opacity: 0 while the lens is shut. */
  ring: number;
  /** The label's round ("Round 23, 6 Dec"): the track the lens is on. */
  round: string;
}

function read(page: Page): Promise<Frame> {
  return page.evaluate(() => {
    // The copy that shows: the other width's is display: none, so it has no boxes
    const over = [...document.querySelectorAll("[data-line-over]")].find((o) => o.getClientRects().length > 0);
    // The line types in parts (its driver's name in colour): all of them
    const parts = [...(over?.querySelectorAll<HTMLElement>("[data-line-typed]") ?? [])];
    const ring = document.querySelector("[data-lens-ring]");
    const chip = over?.querySelector("[data-line-chip]");
    if (!parts.length || !ring) throw new Error(parts.length ? "no lens" : "no line typing in");
    const sum = (f: (p: HTMLElement) => number) => parts.reduce((n, p) => n + f(p), 0);
    return {
      chip: chip ? Number(getComputedStyle(chip).opacity) : null,
      typed: sum((p) => p.firstElementChild?.textContent?.length ?? 0),
      full: sum((p) => p.dataset.text?.length ?? 0),
      on: [...document.querySelectorAll("[data-win][data-win-on]")].map((g) => Number(g.getAttribute("data-win"))),
      ring: Number(getComputedStyle(ring).opacity),
      round: document.querySelector("[data-lens-label] [data-round]")?.textContent ?? "",
    };
  });
}

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the lens opens first and the map draws out from it, then the engineer's line types in from 1.4s as its driver's wins light in round order", async ({
    page,
  }) => {
    await load(page);
    // The map draws out from the lens's race (the craft pass, round 4, B1): its track's line is the one that starts at
    // once, in the off-season the last race run on a laptop and the first track on a phone, where the scroll starts
    const delays = await page
      .locator('[data-map-field] path[pathLength="1"]')
      .evaluateAll((ps) => ps.map((p) => parseFloat((p as SVGPathElement).style.animationDelay)));
    expect(delays.filter((d) => d === 0)).toHaveLength(1);
    const from = delays.indexOf(0);
    expect(from).toBe(phone(page) ? 0 : delays.length - 1);
    const rounds = json<SavedRace[]>("seasons-2026-races-final.json")
      .filter((r) => r.winner?.surname === "Antonelli")
      .map((r) => r.round);
    expect(rounds).toEqual([2, 3, 4, 5, 6, 10, 13, 14, 18, 22]);
    // Every round run: as many wins as the briefing counts, and the invitation asks how each was won
    expect(json<SavedBriefing>("briefing/off-season-2026.json").picture.drivers?.[0]?.wins).toBe(rounds.length);
    await expect(wins(page)).toHaveCount(rounds.length);
    const whole = `Antonelli is the 2026 champion. ${tap(page)} any track to ask me how that race was won.`;
    await expect(line(page)).toHaveText(whole);
    // Five seconds of the page's clock, a frame every 50ms: frame i is (i + 1) x 50ms after the map appeared
    const seen: Frame[] = [];
    for (let i = 0; i < 100; i++) {
      await page.clock.runFor(50);
      seen.push(await read(page));
    }
    // What types in is that line
    expect(new Set(seen.map((s) => s.full))).toEqual(new Set([whole.length]));
    const done = seen.findIndex((s) => s.typed === s.full);
    expect([seen[23].typed, done > 23]).toEqual([0, true]); // nothing typed 1.2s in
    if ((page.viewportSize()?.width ?? 0) >= 1100) {
      // In the ask box the line sits under the box's own chip, with none of its own (the craft pass, round 3, S1)
      expect(seen.every((s) => s.chip === null)).toBe(true);
    } else {
      // Its chip keys up with the first word, not alone under the headline as the map draws (frame 27 is 1400ms)
      expect(seen.slice(0, 28).every((s) => s.chip === 0)).toBe(true);
      expect(seen.at(-1)?.chip).toBe(1);
    }
    const typed = seen.map((s) => s.typed);
    expect(typed).toEqual([...typed].sort((a, b) => a - b)); // never backwards
    // The night comes first: the lens is open within 600ms, long before the line types, and stays open on its race
    // while it types and after (the tour's first step waits till the line has rested, tourAt)
    const lit = seen.findIndex((s) => s.ring > 0.5);
    expect([lit >= 0, lit < 12]).toEqual([true, true]);
    expect(seen.slice(lit, done + 10).every((s) => s.ring > 0.5)).toBe(true);
    expect(seen.slice(lit + 12, done + 10).every((s) => roundIs(from + 1).test(s.round))).toBe(true);
    const first = rounds.map((r) => seen.findIndex((s) => s.on.includes(r)));
    expect([...seen[done].on].sort((a, b) => a - b)).toEqual(rounds); // all lit by the line's end
    expect(first).toEqual([...first].sort((a, b) => a - b)); // in round order
    expect(new Set(first).size).toBeGreaterThan(5); // one by one
  });

  test("pointing at a track moves the lens to it at once, while the line is still typing", async ({ page }) => {
    // A phone has no mouse: its scroll opens the lens
    if (phone(page)) return;
    await load(page);
    await page.clock.runFor(1600);
    await page.mouse.move(...(await trackMiddle(page, 5)));
    for (let i = 0; i < 40; i++) await page.clock.runFor(16);
    const s = await read(page);
    expect([s.ring > 0.5, s.typed > 0, s.typed < s.full]).toEqual([true, true, true]); // open, mid-line
    // and it lands on the track pointed at (the label swaps once the glide slows)
    for (let i = 0; i < 60; i++) await page.clock.runFor(16);
    expect((await read(page)).round).toMatch(roundIs(6));
  });

  test("the lens holds the season's last race six seconds past the entrance, then the tour jumps to round 1, and its label is never cut by the rim", async ({
    page,
  }) => {
    // A phone's lens follows the scroll: no tour
    if (phone(page)) return;
    test.setTimeout(90_000);
    await load(page);
    // 13.5 seconds of the page's clock, a frame every 50ms: how far the iris is open (the label's clip against the
    // lens's radius), the label's opacity and the round it names
    const frames: { open: number; label: number; round: string }[] = [];
    for (let i = 0; i < 270; i++) {
      await page.clock.runFor(50);
      frames.push(
        await page.evaluate(() => {
          const label = document.querySelector<HTMLElement>("[data-lens-label]");
          const r = (document.querySelector<HTMLElement>("[data-lens-glass]")?.offsetWidth ?? 0) / 2;
          const clip = /circle\(([\d.]+)px/.exec(label?.style.clipPath ?? "")?.[1];
          return {
            open: r > 0 && clip ? Number(clip) / r : 0,
            label: Number(label?.style.opacity || 0),
            round: label?.querySelector("[data-round]")?.textContent ?? "",
          };
        }),
      );
    }
    // The label comes in only once the lens is whole and goes before it shuts, so no frame shows it cut by the rim
    // (critic 5's #6)
    const cut = frames.findIndex((f) => f.label > 0.02 && f.open < 0.985);
    expect(cut, `frame ${cut}: ${JSON.stringify(frames[cut])}`).toBe(-1);
    // It first shows on the season's last race and stays, whole, through 10 seconds: the line's typing and rest
    // (tourAt, about 4.7s here) and six seconds more (critic 5's #5: the tour's jump came as the entrance settled)
    const first = frames.findIndex((f) => f.label > 0.98);
    expect([first >= 0, first < 40]).toEqual([true, true]);
    const held = frames.slice(first, 200);
    expect(held.every((f) => roundIs(23).test(f.round) && f.label > 0.98 && f.open > 0.99)).toBe(true);
    // Then it jumps to round 1 and shows there, whole
    const landed = frames.findIndex((f, i) => i >= 200 && roundIs(1).test(f.round) && f.label > 0.98);
    expect(landed, JSON.stringify(frames.slice(200).map((f) => [f.round.slice(0, 8), f.label, f.open.toFixed(2)]))).toBeGreaterThan(0);
  });
});

test("on a phone, a track the keyboard focuses is brought into view above the ask box", async ({ page }) => {
  if (!phone(page)) return;
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await page.getByRole("button", { name: /^Round 10, / }).focus();
  await expect(lensRound(page)).toHaveText(roundIs(10));
  await expect
    .poll(async () => {
      const [, y] = await trackMiddle(page, 9);
      const ask = await page.locator("#ask").boundingBox();
      return y > 0 && y < (ask?.y ?? 0);
    })
    .toBe(true);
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

/**
 * On a laptop, the open answer's surface and the box's dark painted under the box (his pick, round 5: (b2)), against
 * the box and the band's bottom edge, in the window's px. `foot` is null while the box's dark isn't painted down.
 */
function answerFoot(page: Page) {
  return page.evaluate(() => {
    const surface = document.querySelector("[data-answer-surface]");
    const box = document.getElementById("ask");
    const band = document.querySelector("[data-words]");
    const foot = box?.querySelector(":scope > [data-box-foot]");
    if (!surface || !box || !band || !foot) return null;
    const [s, b, f] = [surface.getBoundingClientRect(), box.getBoundingClientRect(), foot.getBoundingClientRect()];
    return {
      surface: [s.left, s.top, s.right, s.bottom],
      box: [b.left, b.top, b.right, b.bottom],
      bandBottom: band.getBoundingClientRect().bottom,
      foot: f.height > 0 ? [f.left, f.top, f.right, f.bottom] : null,
      footColour: getComputedStyle(foot).backgroundColor,
      boxColour: getComputedStyle(box).backgroundColor,
      tall: surface.hasAttribute("data-tall"),
    };
  });
}

/**
 * The surface keeps to the box's height (waiting, a failure, no answer, a short one): not marked tall, its bottom on
 * the box's, no dark painted under the box. Polled: under reduced motion every property takes a 0.01ms transition
 * (globals.css), so in the frame a surface goes back to the box's height it still has its old bottom.
 */
async function expectBoxHeight(page: Page, what: string) {
  await expect
    .poll(
      async () => {
        const m = await answerFoot(page);
        return m && [m.tall, Math.abs((m.surface[3] ?? 0) - (m.box[3] ?? 99)) <= 0.5, m.foot === null];
      },
      { message: what },
    )
    .toEqual([false, true, true]);
}

test("on a laptop an answer that fits keeps to the box's height, and a longer one reaches the page's foot while the box and the map stay put", async ({
  page,
}) => {
  // Critic 4's change 2, with his pick (round 5: (b2), 20px): the room the bigger type needs comes from the band's
  // foot, the box's dark going down with the answer, so the bottom reads as one slab; the box, the map and the lens
  // never move
  if ((page.viewportSize()?.width ?? 0) < 1100) return;
  await page.route("**/api/v1/chat", (route) => {
    const asked = String((route.request().postDataJSON() as { message?: string }).message ?? "");
    const said = asked.includes("whole story")
      ? "The race came down to the last stint and the tyres. ".repeat(24)
      : "Antonelli won it by 40 points.";
    const events = [{ type: "token", data: said }, { type: "done" }];
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  const answers = page.getByRole("log", { name: "Answers" });
  const send = page.locator("#ask button[type='submit']");
  const paths = page.locator('[data-map-field] path[pathLength="1"]');
  const places = () =>
    paths.evaluateAll((ps) =>
      ps.map((p) => {
        const b = p.getBoundingClientRect();
        return [b.x, b.y, b.width, b.height].map(Math.round);
      }),
    );
  // The long answer has taken the room: the surface at the band's bottom edge, the box's dark painted down too
  const reached = async () => {
    const m = await answerFoot(page);
    return !!m?.foot && Math.abs((m.surface[3] ?? 0) - m.bandBottom) <= 0.5;
  };
  for (const [width, height] of [[1440, 900], [1280, 720]] as const) {
    await page.setViewportSize({ width, height });
    await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
    const where = `${width}x${height}`;
    // A short answer: the surface as tall as the box
    await send.click();
    await expect(answers).toContainText("Antonelli won it by 40 points.");
    await expectBoxHeight(page, `${where}, short`);
    const short = await answerFoot(page);
    // The map's re-measure waits for its size to rest (200ms), and the lens glides
    await page.waitForTimeout(1000);
    const tracks = await places();
    // A long one reaches the band's bottom edge, and so does the box's dark under the box, in the box's colour and
    // width; the surface's top, the box and every track stay put
    await box(page).fill("Tell me the whole story");
    await send.click();
    await expect(answers).toContainText("the last stint");
    // Polled: under reduced motion every property takes a 0.01ms transition (globals.css), so the first frame after the
    // mark still has the surface's old bottom
    await expect.poll(() => reached(), { message: where }).toBe(true);
    const long = await answerFoot(page);
    const [s0, s1, b0, b1] = [short?.surface ?? [], long?.surface ?? [], short?.box ?? [], long?.box ?? []];
    expect(Math.abs((s1[3] ?? 0) - (long?.bandBottom ?? 99)), where).toBeLessThanOrEqual(0.5);
    for (const i of [0, 1, 2]) expect(Math.abs((s1[i] ?? 0) - (s0[i] ?? 99)), where).toBeLessThanOrEqual(0.5);
    for (const i of [0, 1, 2, 3]) expect(Math.abs((b1[i] ?? 0) - (b0[i] ?? 99)), where).toBeLessThanOrEqual(0.5);
    const f = long?.foot ?? [];
    expect(
      [f[0] - b1[0], f[1] - b1[3], f[2] - b1[2], f[3] - (long?.bandBottom ?? 0)].map((d) => Math.abs(d) <= 0.5),
      where,
    ).toEqual([true, true, true, true]);
    expect(long?.footColour, where).toBe(long?.boxColour);
    // The surface reached down by the band's foot (40px from 1334px wide, 38 at 1280)
    expect((s1[3] ?? 0) - (s0[3] ?? 0), where).toBeGreaterThanOrEqual(37);
    await page.waitForTimeout(1000);
    expect(await places(), where).toEqual(tracks);
    // A click on a track flashes the box's edge (with motion): round the box and its dark painted down, so no red edge
    // crosses the slab
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await clickTrack(page, 2);
    const flash = await page.locator("#ask > [data-ask-flash]").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.top, r.bottom];
    });
    expect(Math.abs((flash[0] ?? 0) - (b1[1] ?? 99)), where).toBeLessThanOrEqual(0.5);
    expect(Math.abs((flash[1] ?? 0) - (long?.bandBottom ?? 99)), where).toBeLessThanOrEqual(0.5);
    await page.emulateMedia({ reducedMotion: "reduce" });
    // The next question starts at the box's height again, and so does one after Hide
    await box(page).fill("And in short?");
    await send.click();
    await expect(answers).toContainText("Antonelli won it by 40 points.");
    await expectBoxHeight(page, `${where}, a short follow-up`);
    await box(page).fill("Tell me the whole story");
    await send.click();
    await expect(answers).toContainText("the last stint");
    await expect.poll(() => reached(), { message: where }).toBe(true);
    await page.getByRole("button", { name: "Hide the answer" }).click();
    await expect(answers).toHaveCount(0);
    await box(page).fill("And in short?");
    await send.click();
    await expect(answers).toContainText("Antonelli won it by 40 points.");
    await expectBoxHeight(page, `${where}, after Hide`);
    // The next window's page starts without this thread (the homepage keeps it for the tab)
    await page.evaluate(() => sessionStorage.clear());
  }
});

test("a long answer never moves the map: every track stays put and the lens stays on its track", async ({ page }) => {
  // His Dec 14 ask: on a laptop the answer takes the headline's place, and on a tablet the page grows below the ask
  // box, so nothing on the map shifts when an answer opens
  if (phone(page)) return;
  await longAnswers(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  const paths = page.locator('[data-map-field] path[pathLength="1"]');
  const n = await paths.count();
  // Each track's place on the page (not the window, so a page that grows below doesn't count as a move)
  const places = () =>
    paths.evaluateAll((ps) =>
      ps.map((p) => {
        const b = p.getBoundingClientRect();
        return [b.x + scrollX, b.y + scrollY, b.width, b.height].map(Math.round);
      }),
    );
  // The last track, nearest the ask box
  await clickTrack(page, n - 1);
  await expect(lensRound(page)).toHaveText(roundIs(n));
  const before = await places();
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("the last stint");
  // The map's re-measure waits for its size to rest (200ms), and the lens glides
  await page.waitForTimeout(1000);
  expect(await places()).toEqual(before);
  await expect(lensRound(page)).toHaveText(roundIs(n));
  // The lens is over its track, not over the room the track left: the track's middle well inside it (the lens slides
  // up to keep its air from the words, so on the last row its track sits below its centre)
  const ring = await page.locator("[data-lens-ring]").boundingBox();
  const [tx, ty] = await trackMiddle(page, n - 1);
  const r = (ring?.width ?? 0) / 2;
  expect(r).toBeGreaterThan(0);
  expect(Math.hypot((ring?.x ?? 0) + r - tx, (ring?.y ?? 0) + r - ty)).toBeLessThan(r * 0.7);
});

test("on a short phone, a long answer that raises the ask box leaves the race's label in view", async ({ page }) => {
  await longAnswers(page);
  if (phone(page)) await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 740 });
  // Race week's label and after a race's podium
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
    await expectLabelClear(page);
    await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
    await expect(page.getByRole("log", { name: "Answers" })).toContainText("the last stint");
    // The answers get shorter on a short phone, so the label (a podium included) stays in view
    await expectLabelClear(page);
    await expect.poll(() => labelInLens(page)).toBe("inside");
  }
});

test("on a taller phone after a race, a long answer leaves the podium in view", async ({ page }) => {
  if (!phone(page)) return;
  await longAnswers(page);
  await open(page, "after-race-abu-dhabi", "2026-12-07T12:00:00Z");
  await page.locator("#ask").getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("the last stint");
  await expectLabelClear(page);
});

test("on a phone, a drag inside the ask box's answers keeps the tapped track", async ({ page }) => {
  if (!phone(page)) return;
  await longAnswers(page);
  await open(page, "off-season-2026", "2026-12-13T18:00:00Z");
  await clickTrack(page, 1);
  await expect(lensRound(page)).toHaveText(roundIs(2));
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
  await expect(lensRound(page)).toHaveText(roundIs(2));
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
