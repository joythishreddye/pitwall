import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

// The briefing homepage (docs/briefs/001-briefing-homepage.md). The endpoint picks the view, so each test
// serves one saved example from e2e/fixtures/api/briefing/ (backend/scripts/write_briefing_fixtures.py) and
// fixes the clock to that example's moment. The fixture API alone answers with the off-season example.

// Nothing reaches the network beyond this machine (as in shell.spec.ts)
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

test.use({ timezoneId: "America/Los_Angeles" });

/** Serve one saved briefing example for this page, and fix the clock to its moment. */
async function openBriefing(page: Page, example: string, at: string) {
  const file = path.join(test.info().project.testDir, "fixtures/api/briefing", `${example}.json`);
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ path: file }));
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/");
}

/** A saved example as JSON, to serve changed. */
async function savedBriefing<T>(example: string): Promise<T> {
  const file = path.join(test.info().project.testDir, "fixtures/api/briefing", `${example}.json`);
  return JSON.parse(await readFile(file, "utf8")) as T;
}

/** The off-season example's fields the changed copies below touch. */
interface OffSeason {
  generatedAt: string;
  picture: { afterRound: number; drivers: unknown[] };
}

/** Serve a saved example changed into a case none of them covers, and fix the clock to its moment. */
async function openChangedBriefing<T>(page: Page, example: string, at: string, change: (briefing: T) => T) {
  const briefing = change(await savedBriefing<T>(example));
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ json: briefing }));
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/");
}

function picture(page: Page) {
  return page.locator('section[aria-labelledby="picture-heading"]');
}

test("race week in Qatar counts down to lights out", async ({ page }) => {
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Qatar Grand Prix");
  // The heading face's letter-spacing (DESIGN.md: -0.01em), so -0.24 px at the title's 24 px
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("letter-spacing", "-0.24px");
  await expect(page.getByText("RACE WEEK · ROUND 22 OF 23", { exact: true })).toBeVisible();
  await expect(page.getByRole("timer", { name: "Time to the race" })).toHaveText("03D:21H:00M:00S");
  await expect(picture(page)).toContainText("Lusail International Circuit");
  await expect(picture(page).getByRole("listitem").first()).toContainText("Practice 1");
  await expect(picture(page).getByRole("listitem").first()).toContainText("Next");
  // With reduced motion the calls don't type in
  await expect(page.getByText("Tap a line for details", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Race week: Lusail, round 22 of 23\./ })).toBeVisible();
});

test("race week before 2027's opener counts down with no session times yet", async ({ page }) => {
  await openBriefing(page, "race-week-australia-2027", "2027-02-22T04:00:00Z");
  await expect(page.getByRole("timer", { name: "Time to the race" })).toHaveText("13D:00H:00M:00S");
  await expect(picture(page)).toContainText("The session times aren't out yet.");
  // Faces with no photo and no team show the code
  await expect(page.getByText("ANT", { exact: true }).first()).toBeVisible();
});

test("after a race, the picture shows the podium and links to the full result", async ({ page }) => {
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Antonelli wins in Lusail");
  await expect(picture(page).getByRole("listitem").first()).toContainText("Andrea Kimi Antonelli");
  await expect(page.getByRole("link", { name: "See the full result" })).toHaveAttribute("href", "/races/195");
  await expect(page.getByRole("timer")).toHaveCount(0);
});

test("the off-season shows the title fight", async ({ page }) => {
  await openBriefing(page, "off-season-2026", "2026-12-09T13:00:00Z");
  await expect(picture(page)).toContainText("After round 23");
  await expect(picture(page).locator("svg").first()).toBeVisible();
  // Each driver's points carry their chart line's legend mark, so a number matches its line (DESIGN.md: team
  // colour wherever a driver appears): a team-colour square, or a dashed bar for a teammate's dashed line
  const marks = await picture(page)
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
    { text: "VER 347", colour: "rgb(54, 113, 198)", dashes: "none" },
    { text: "NOR 291", colour: "rgb(255, 128, 0)", dashes: "none" },
    {
      text: "RUS 286",
      colour: "rgba(0, 0, 0, 0)",
      dashes: expect.stringMatching(new RegExp(`^repeating-linear-gradient\\(90deg, ${mercedes.replace(/[()]/g, "\\$&")}`)),
    },
    { text: "HAM 285", colour: "rgb(232, 0, 45)", dashes: "none" },
  ]);
  // Nothing in the picture glows (DESIGN.md: no shadows), so the chart's legend marks and the points' marks match
  const glowing = await picture(page).evaluate(
    (panel) => [...panel.querySelectorAll("*")].filter((el) => getComputedStyle(el).boxShadow !== "none").length,
  );
  expect(glowing).toBe(0);
});

test("a line opens its detail and closes it again", async ({ page }) => {
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  const line = page.getByRole("button", { name: /Race week: Lusail, round 22 of 23\./ });
  const detail = page.getByText("The Lusail International Circuit. Practice 1 is", { exact: false });
  await expect(line).toHaveAttribute("aria-expanded", "false");
  await expect(detail).toBeHidden();
  await line.click();
  await expect(line).toHaveAttribute("aria-expanded", "true");
  await expect(detail).toBeVisible();
  await line.click();
  await expect(line).toHaveAttribute("aria-expanded", "false");
  await expect(detail).toBeHidden();
});

/**
 * Where the picture and the ask panel end, in px from the top, and the empty panel under the picture's content:
 * the picture's bottom minus its last item's bottom: the content's 16 px padding and the 1 px border when
 * nothing is empty.
 */
function columnEnds(page: Page) {
  return page.evaluate(() => {
    const pic = document.querySelector('section[aria-labelledby="picture-heading"]');
    const ask = document.querySelector('section[aria-labelledby="ask-heading"]');
    const last = pic?.lastElementChild?.lastElementChild;
    if (!pic || !ask || !last) throw new Error("the page has no picture or ask panel");
    const bottom = pic.getBoundingClientRect().bottom;
    return { picture: bottom, ask: ask.getBoundingClientRect().bottom, empty: bottom - last.getBoundingClientRect().bottom };
  });
}

/** Two columns from 1360 px: the briefing and the ask panel on the left, the picture beside them. */
function twoColumns(page: Page) {
  return (page.viewportSize()?.width ?? 0) >= 1360;
}

/** With two columns the picture ends with the ask panel; either way no empty panel sits under its content. */
async function expectPictureFillsItsColumn(page: Page) {
  const ends = await columnEnds(page);
  expect(ends.empty).toBeLessThanOrEqual(18);
  if (twoColumns(page)) expect(Math.abs(ends.picture - ends.ask)).toBeLessThanOrEqual(1);
}

// Brief 001: at 1440 the picture grows to its column's full height, with no empty panel under its content
// (Joythish's pick on Nov 29: grown, with the podium's faces at 96 px). A line opened on the left makes the column
// taller, and the picture follows it there and back.
for (const [view, example, at] of [
  ["after-race", "after-race-qatar", "2026-11-29T20:00:00Z"],
  ["off-season", "off-season-2026", "2026-12-09T13:00:00Z"],
] as const) {
  test(`the ${view} picture fills its column, and follows a line opened and closed`, async ({ page }) => {
    await openBriefing(page, example, at);
    await expect(picture(page).getByRole("listitem").first()).toBeVisible();
    await expectPictureFillsItsColumn(page);

    const line = page.locator("button[aria-expanded]").nth(3);
    await line.click();
    await expect(line).toHaveAttribute("aria-expanded", "true");
    await expectPictureFillsItsColumn(page);
    await line.click();
    await expect(line).toHaveAttribute("aria-expanded", "false");
    await expectPictureFillsItsColumn(page);
  });
}

test("the podium's faces are 96 px beside the briefing and 48 px under it", async ({ page }) => {
  await openBriefing(page, "after-race-qatar", "2026-11-29T20:00:00Z");
  const podium = picture(page).getByRole("listitem");
  await expect(podium).toHaveCount(3);
  const faces = await podium.evaluateAll((items) =>
    items.map((item) => item.querySelector('[aria-hidden="true"]')?.getBoundingClientRect().height),
  );
  const side = twoColumns(page) ? 96 : 48;
  expect(faces).toEqual([side, side, side]);
});

test("the title fight's chart takes the column's height beside the briefing, and is 240 px under it", async ({
  page,
}) => {
  await openBriefing(page, "off-season-2026", "2026-12-09T13:00:00Z");
  const chart = picture(page).locator('svg[aria-label="Championship points progression"]');
  await expect(chart).toBeVisible();
  const height = await chart.evaluate((svg) => svg.getBoundingClientRect().height);
  if (twoColumns(page)) expect(height).toBeGreaterThan(400);
  else expect(height).toBe(240);
});

// The API sends the title fight with no drivers when its chart can't be drawn true to the standings: a round-by-round
// series that doesn't end on the totals, or none stored (backend/app/briefing/page.py). The picture says so in one
// line and keeps to it: it used to say "Loading progression data" for good, over an empty "After round" list, in a
// panel stretched to the column's foot.
test("a title fight with no drivers says its chart isn't ready, and the picture keeps to that line", async ({
  page,
}) => {
  await openChangedBriefing<OffSeason>(page, "off-season-2026", "2026-12-09T13:00:00Z", (briefing) => ({
    ...briefing,
    picture: { ...briefing.picture, drivers: [] },
  }));
  await expect(picture(page)).toContainText(
    "The round-by-round chart isn't ready yet. It comes back once the data catches up.",
  );
  await expect(picture(page).getByText(/loading/i)).toHaveCount(0);
  await expect(picture(page).getByText(/after round/i)).toHaveCount(0);
  await expect(picture(page).locator("svg")).toHaveCount(0);
  await expect(picture(page).getByRole("listitem")).toHaveCount(0);
  const ends = await columnEnds(page);
  expect(ends.empty).toBeLessThanOrEqual(18);
  // Beside the briefing it ends well above the ask panel's foot, rather than stretching to it
  if (twoColumns(page)) expect(ends.picture).toBeLessThan(ends.ask - 100);
});

test("before a season's first result, the title fight says when its chart starts", async ({ page }) => {
  await openChangedBriefing<OffSeason>(page, "off-season-2026", "2026-12-09T13:00:00Z", (briefing) => ({
    ...briefing,
    picture: { ...briefing.picture, afterRound: 0, drivers: [] },
  }));
  await expect(picture(page)).toContainText("The chart starts once round 1 has a result.");
  await expect(picture(page)).not.toContainText("isn't ready");
  await expect(picture(page).getByText(/loading|after round/i)).toHaveCount(0);
});

test("race week's picture keeps to its content, even when open lines make the briefing taller", async ({ page }) => {
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  await expect(page.getByRole("timer", { name: "Time to the race" })).toBeVisible();
  const lines = page.locator("button[aria-expanded]");
  await expect(lines).toHaveCount(5);
  expect((await columnEnds(page)).empty).toBeLessThanOrEqual(18);
  for (let i = 0; i < 5; i++) await lines.nth(i).click();
  await expect(lines.nth(4)).toHaveAttribute("aria-expanded", "true");
  const ends = await columnEnds(page);
  expect(ends.empty).toBeLessThanOrEqual(18);
  // the open lines carry the briefing past the picture, which stays its own height
  if (twoColumns(page)) expect(ends.ask).toBeGreaterThan(ends.picture + 16);
});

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
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Qatar Grand Prix");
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

test("an open page waiting on a result asks again within 5 minutes and shows the podium", async ({ page }) => {
  const dir = path.join(test.info().project.testDir, "fixtures/api/briefing");
  let asks = 0;
  await page.route("**/api/v1/briefing**", (route) => {
    asks += 1;
    const example = asks === 1 ? "results-soon-las-vegas" : "after-race-las-vegas";
    return route.fulfill({ path: path.join(dir, `${example}.json`) });
  });
  await page.clock.install({ time: new Date("2026-11-22T07:00:00Z") });
  await page.goto("/");
  await expect(page.getByText("Results soon", { exact: true })).toBeVisible();
  await page.clock.fastForward("05:01");
  await expect(page.getByRole("link", { name: "See the full result" })).toBeVisible();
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
async function openPausedAt<T>(page: Page, at: string, first: T, later: (ask: number) => T | "down") {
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
  await page.goto("/");
  await page.clock.pauseAt(new Date(at));
  release();
  return () => asks;
}

/** Move the paused clock on to `seconds` after `at`; a timer due on the way fires once, as when a laptop wakes. */
async function pauseAfter(page: Page, at: string, seconds: number) {
  await page.clock.pauseAt(new Date(Date.parse(at) + seconds * 1000));
}

// A session's tags hold only until the briefing's validUntil, its next session start or end. The page asks again at
// most once a minute and keeps its briefing through a failed ask, so at that moment it stops showing LIVE and NEXT
// on its own clock and says it's updating, until a newer briefing comes (DESIGN.md: no LIVE label outside a session)
test("past its validUntil, race week drops its Live and Next tags until a newer briefing, even when an ask fails", async ({
  page,
}) => {
  const at = "2026-11-27T17:59:30Z"; // 30 s before Practice 2's scheduled end
  const live = await qatarAt(at, ["done", "live", "next", "later", "later"], "2026-11-27T18:00:00Z");
  const newer = await qatarAt("2026-11-27T18:01:30Z", ["done", "done", "next", "later", "later"], "2026-11-28T14:30:00Z");
  const asks = await openPausedAt(page, at, live, (ask) => (ask === 2 ? "down" : newer));
  const sessions = picture(page).getByRole("listitem");
  const tag = (text: string) => picture(page).getByText(text, { exact: true });
  const weekend = (name: string) => picture(page).getByRole("heading", { level: 3, name, exact: true });

  await stepUntil(page, tag("Live"), 1);
  // Before its validUntil, the tags stand
  await pauseAfter(page, at, 29);
  await expect(sessions.nth(1)).toContainText("Live");
  await expect(picture(page).locator("[data-dot]")).toHaveCount(1);
  await expect(sessions.nth(2)).toContainText("Next");
  await expect(weekend("This weekend")).toBeVisible();

  // Past it, before the page may ask again: Live and Next go, while Done, the times and the countdown stay
  await pauseAfter(page, at, 31);
  await stepUntil(page, weekend("This weekend · Updating"), 1);
  await expect(tag("Live")).toHaveCount(0);
  await expect(picture(page).locator("[data-dot]")).toHaveCount(0);
  await expect(tag("Next")).toHaveCount(0);
  await expect(sessions.nth(0)).toContainText("Done");
  await expect(sessions.nth(1)).toContainText("Fri 27 Nov, 9:00 am PST");
  await expect(page.getByRole("timer", { name: "Time to the race" })).toBeVisible();
  expect(asks()).toBe(1);

  // The next ask fails: the page keeps its briefing, and still says it's updating
  await pauseAfter(page, at, 61);
  await expect.poll(asks).toBe(2);
  await page.clock.runFor(100);
  await expect(weekend("This weekend · Updating")).toBeVisible();
  await expect(tag("Live")).toHaveCount(0);

  // A newer briefing brings its tags back
  await pauseAfter(page, at, 125);
  await expect.poll(asks).toBe(3);
  await stepUntil(page, weekend("This weekend"), 1);
  await expect(sessions.nth(1)).toContainText("Done");
  await expect(sessions.nth(2)).toContainText("Next");
});

test("past its validUntil, 'Race under way' gives way to 'Updating'", async ({ page }) => {
  const at = "2026-11-29T17:59:30Z"; // 30 s before the race's scheduled end
  const live = await qatarAt(at, ["done", "done", "done", "done", "live"], "2026-11-29T18:00:00Z", "under_way");
  await openPausedAt(page, at, live, () => "down");
  const text = (shown: string) => picture(page).getByText(shown, { exact: true });

  await stepUntil(page, text("Race under way"), 1);
  await pauseAfter(page, at, 29);
  await expect(text("Race under way")).toBeVisible();
  await expect(text("Live")).toBeVisible();

  await pauseAfter(page, at, 31);
  await stepUntil(page, text("Updating"), 1);
  await expect(text("Race under way")).toHaveCount(0);
  await expect(text("Live")).toHaveCount(0);
  await expect(text("Lights out Sun 29 Nov, 8:00 am PST")).toBeVisible();
  await expect(text("Done")).toHaveCount(4);
});

// Back on the homepage from another page after a session ended, the page starts from the briefing it kept; or the
// briefing arrives already past its validUntil. Either way LIVE and NEXT never reach the page, not even for a frame.
test("a briefing already past its validUntil says it's updating from its first paint, with no Live or Next shown", async ({
  page,
}) => {
  const briefing = await qatarAt("2026-11-27T17:59:30Z", ["done", "live", "next", "later", "later"], "2026-11-27T18:00:00Z");
  // Counts every Live or Next tag and live dot ever added to the picture, however soon it goes again (the sidebar's
  // Live link isn't one)
  await page.addInitScript(() => {
    const seen = { tags: 0 };
    Object.assign(window, { seenTags: seen });
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          for (const el of [node, ...node.querySelectorAll("*")]) {
            if (!el.closest('section[aria-labelledby="picture-heading"]')) continue;
            const text = el.childElementCount === 0 ? (el.textContent ?? "").trim() : "";
            if (el.hasAttribute("data-dot") || text === "Live" || text === "Next") seen.tags += 1;
          }
        }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ json: briefing }));
  await page.clock.setFixedTime(new Date("2026-11-27T18:00:31Z"));
  await page.goto("/");
  await expect(picture(page).getByRole("heading", { level: 3, name: "This weekend · Updating", exact: true })).toBeVisible();
  await expect(picture(page)).toContainText("Done");
  expect(await page.evaluate(() => (window as unknown as { seenTags: { tags: number } }).seenTags.tags)).toBe(0);
});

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
  const asks = await openPausedAt(page, at, withPhoto(failing, "2026-11-29T20:00:30Z"), () =>
    withPhoto(newer, "2026-12-02T16:00:00Z"),
  );
  const winner = picture(page).getByRole("listitem").first();
  const code = winner.getByText("ANT", { exact: true });

  await stepUntil(page, winner, 1);
  // The photo loads lazily: bring it on screen, as it's below the fold at 390
  await winner.scrollIntoViewIfNeeded();
  await stepUntil(page, code, 1);
  await expect(winner.locator("img")).toHaveCount(0);

  // A later briefing brings a newer link, and the tile tries it
  await pauseAfter(page, at, 61);
  await expect.poll(asks).toBe(2);
  await stepUntil(page, winner.locator(`img[src="${newer}"]`), 1);
  await expect.poll(() => winner.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await expect(code).toHaveCount(0);
});

// The page makes one request, so a failed one leaves nothing to show but the retry notice (the old homepage's
// partial-data notices went with its tiles: home-partial.spec.ts before brief 001).
test("a briefing that doesn't arrive says so, keeps its notice through a failed retry, then loads", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("net::ERR_FAILED")) errors.push(msg.text());
  });
  const briefing = /\/api\/v1\/briefing(\?.*)?$/;
  await page.route(briefing, (route) => route.abort("failed"));
  await page.clock.setFixedTime(new Date("2026-11-25T19:00:00Z"));
  await page.goto("/");

  const notice = page.getByTestId("data-link-down");
  await expect(notice).toContainText("Data link lost");

  // A retry that fails again keeps the same notice up: a remount would restart its auto-retries from zero, so
  // they'd never stop, and the loader would flash in between
  await notice.evaluate((el) => el.setAttribute("data-first", "yes"));
  const failedAgain = page.waitForEvent("requestfailed", (req) => briefing.test(req.url()));
  await notice.getByRole("button", { name: "Retry now" }).click();
  await failedAgain;
  await expect(page.getByRole("button", { name: "Retry now" })).toBeEnabled();
  await expect(page.locator('[data-testid="data-link-down"][data-first="yes"]')).toHaveCount(1);
  await expect(page.getByText("Loading the briefing")).toHaveCount(0);

  // The next retry gets through, with the saved Qatar race-week example
  await page.unroute(briefing);
  const file = path.join(test.info().project.testDir, "fixtures/api/briefing", "race-week-qatar.json");
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ path: file }));
  await notice.getByRole("button", { name: "Retry now" }).click();
  await expect(page.getByTestId("data-link-down")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Qatar Grand Prix");
  expect(errors).toEqual([]);
});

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
  const file = path.join(test.info().project.testDir, "fixtures/api/briefing", "off-season-2026.json");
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
  await page.goto("/");
  await page.clock.pauseAt(new Date("2026-12-09T13:01:00Z"));
  release();
}

/** Step the paused clock a frame at a time until `ready` has `count` elements: the page's timers run only when it moves. */
async function stepUntil(page: Page, ready: Locator, count: number) {
  await expect(async () => {
    await page.clock.runFor(16);
    await expect(ready).toHaveCount(count, { timeout: 250 });
  }).toPass({ timeout: 10_000 });
}

/**
 * What each briefing call paints, character by character in reading order: whether it shows (its own visibility,
 * and any clip-path on the call), whether a cyan cursor follows it, and the call's height. A visually hidden copy
 * for screen readers is skipped.
 */
function callStates(page: Page) {
  return page.locator('section[aria-labelledby="briefing-heading"]').evaluate((panel) =>
    [...panel.querySelectorAll<HTMLElement>("[data-call]")].map((call) => {
      const box = call.getBoundingClientRect();
      const sides = /^inset\(([^)]*)\)/.exec(getComputedStyle(call).clipPath)?.[1].trim().split(/\s+/) ?? ["0px"];
      const right = sides[1] ?? sides[0];
      const edge = box.right - (right.endsWith("%") ? (parseFloat(right) / 100) * box.width : parseFloat(right));
      const letters: { ch: string; shown: boolean; cursor: boolean }[] = [];
      const range = document.createRange();
      const walker = document.createTreeWalker(call, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent) continue;
        const style = getComputedStyle(parent);
        if (style.position === "absolute" && parent.getBoundingClientRect().width <= 1) continue;
        const after = getComputedStyle(parent, "::after");
        const cursor = !["none", "normal"].includes(after.content) && after.backgroundColor === "rgb(0, 192, 255)";
        const text = node.textContent ?? "";
        for (let i = 0; i < text.length; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const r = range.getBoundingClientRect();
          letters.push({
            ch: text[i],
            shown: style.visibility === "visible" && r.left + r.width / 2 < edge,
            cursor: cursor && i === text.length - 1,
          });
        }
      }
      return { letters, height: box.height };
    }),
  );
}

type CallState = Awaited<ReturnType<typeof callStates>>[number];
/** A call's letters without its spaces: a space at a line break can hang past the call's edge. */
const glyphs = (call: CallState) => call.letters.filter((l) => l.ch.trim() !== "");

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  // DESIGN.md, Motion, and his pick on Nov 29 (B, after the side-by-side page): the calls type in letter by letter
  // in reading order, one after another, all four in about 1 s, with the engineer's cyan cursor after the letter
  // just typed. The first build uncovered each call across its whole column instead: a call wrapped onto two lines
  // showed the start of its second line before its first was done, and a short call finished early.
  test("the calls type in letter by letter, in reading order, with a cursor, in about 1 s", async ({ page }) => {
    await openOffSeasonPaused(page);
    await stepUntil(page, page.locator("[data-call]"), 4);

    const complete = (frame: CallState[]) => frame.every((call) => glyphs(call).every((l) => l.shown));
    let frame = await callStates(page);
    const frames = [frame];
    let nameChecked = false;
    while (frames.length < 120 && !complete(frame)) {
      await page.clock.runFor(16);
      frame = await callStates(page);
      frames.push(frame);
      const teams = glyphs(frame[2]).filter((l) => l.shown).length;
      if (!nameChecked && teams > 0 && teams < glyphs(frame[2]).length) {
        // Halfway through typing, a screen reader still gets the whole call
        await expect(page.getByRole("button", { name: /Mercedes won the teams' title: 731 points\./ })).toHaveCount(1);
        nameChecked = true;
      }
    }
    expect(complete(frame)).toBe(true);
    expect(nameChecked).toBe(true);

    const sizes = frames[0].map((call) => glyphs(call).length);
    const counts = frames.map((f) => f.map((call) => glyphs(call).filter((l) => l.shown).length));
    frames.forEach((f, n) => {
      f.forEach((call, i) => {
        const shown = glyphs(call).map((l) => l.shown);
        const k = counts[n][i];
        // Reading order: what shows is the start of the call
        expect(shown, `frame ${n}, call ${i}`).toEqual(shown.map((_, j) => j < k));
        // One after another: a call starts once the one before it is done
        if (i > 0 && k > 0) expect(counts[n][i - 1], `frame ${n}, call ${i}`).toBe(sizes[i - 1]);
        // While a call types, one cursor follows its last letter shown (or a space after it); otherwise none
        const cursors = call.letters.flatMap((l, j) => (l.cursor ? [j] : []));
        if (k > 0 && k < sizes[i]) {
          const letters = call.letters.map((l, j) => ({ ...l, j })).filter((l) => l.ch.trim() !== "");
          expect(cursors, `frame ${n}, call ${i}`).toHaveLength(1);
          expect(cursors[0], `frame ${n}, call ${i}`).toBeGreaterThanOrEqual(letters[k - 1].j);
          expect(cursors[0], `frame ${n}, call ${i}`).toBeLessThan(letters[k].j);
        } else {
          expect(cursors, `frame ${n}, call ${i}`).toEqual([]);
        }
      });
    });

    // Each call takes all of its share of the time: its last letter comes just before the next call's first
    const first = (i: number) => counts.findIndex((c) => c[i] > 0);
    const done = (i: number) => counts.findIndex((c) => c[i] === sizes[i]);
    for (let i = 0; i + 1 < sizes.length; i++) expect(first(i + 1) - done(i), `call ${i}`).toBeLessThanOrEqual(2);
    // All four in about 1 s, at 16 ms a frame
    const seconds = ((done(sizes.length - 1) - first(0)) * 16) / 1000;
    expect(seconds).toBeGreaterThan(0.7);
    expect(seconds).toBeLessThan(1.2);

    // Nothing moves while typing: every call keeps the height it has once the typing is over
    await expect(page.getByText("Tap a line for details", { exact: true })).toBeVisible();
    const after = await callStates(page);
    for (const f of frames) expect(f.map((call) => call.height)).toEqual(after.map((call) => call.height));
  });

  // DESIGN.md, Motion: the off-season title fight's lines draw in over 2.4 s. The teammate's dashed line used to
  // fade in at full length, so for about a second it reached further than the champion's.
  test("the title fight's dashed line draws in left to right with the solid ones", async ({ page }) => {
    await openOffSeasonPaused(page);
    const chart = picture(page).locator('svg[aria-label="Championship points progression"]');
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
    const chart = picture(page).locator('svg[aria-label="Championship points progression"]');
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
  // stop short of the end. Turning the window crosses a layout (390 to 900 wide gets the sidebar, 1440 to 900 puts
  // the picture under the briefing), and the chart keeps its lines drawn through that too.
  test("a change of width doesn't draw the title fight's lines in again", async ({ page }) => {
    await openOffSeasonPaused(page);
    const chart = picture(page).locator('svg[aria-label="Championship points progression"]');
    await stepUntil(page, chart.locator("path.chart-line-dash"), 1);
    await page.clock.runFor(2600);
    const size = page.viewportSize() ?? { width: 1440, height: 900 };
    for (const next of [
      { width: size.width + 30, height: size.height },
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

  // The status beside the briefing's title holds the longer label's width from the first paint, so its switch from
  // TRANSMITTING to TAP A LINE FOR DETAILS can't wrap the header on a phone and push everything under it down. Both
  // labels sit at the header's right edge.
  test("the briefing's header doesn't move when the typing ends", async ({ page }) => {
    await openOffSeasonPaused(page);
    const panel = page.locator('section[aria-labelledby="briefing-heading"]');
    await stepUntil(page, panel.getByText("Transmitting", { exact: true }), 1);
    const layout = () =>
      panel.evaluate((section) => {
        const status = section.querySelector("[aria-live]");
        const intro = section.querySelector(":scope > p");
        if (!status || !intro) throw new Error("the briefing has no status or intro");
        const text = document.createRange();
        text.selectNodeContents(status);
        return { introTop: intro.getBoundingClientRect().top, statusRight: text.getBoundingClientRect().right };
      });
    const typing = await layout();
    // The typing takes about 1 s
    await page.clock.runFor(1500);
    await expect(panel.getByText("Tap a line for details", { exact: true })).toHaveCount(1);
    const typed = await layout();
    expect(typed.introTop).toBe(typing.introTop);
    expect(typed.statusRight).toBeCloseTo(typing.statusRight, 0);
  });
});
