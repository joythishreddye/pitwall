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

function picture(page: Page) {
  return page.locator('section[aria-labelledby="picture-heading"]');
}

test("race week in Qatar counts down to lights out", async ({ page }) => {
  await openBriefing(page, "race-week-qatar", "2026-11-25T19:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Qatar Grand Prix");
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

test("the page asks the chat nothing until someone does, and a chip sends one question", async ({ page }) => {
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

  await page.getByRole("button", { name: "When does the race start?" }).click();
  await expect(page.getByRole("log", { name: "Answers" })).toContainText("Lights out is at 8:00 am on Sunday.");
  // Alone, flagged as a chip, and with the reader's zone, as every chat question carries (use-chat.ts)
  expect(asked).toEqual([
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

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  // DESIGN.md, Motion: the off-season title fight's lines draw in over 2.4 s. The teammate's dashed line used to
  // fade in at full length, so for about a second it reached further than the champion's.
  test("the title fight's dashed line draws in left to right with the solid ones", async ({ page }) => {
    const file = path.join(test.info().project.testDir, "fixtures/api/briefing", "off-season-2026.json");
    // The briefing waits until the clock is paused, so the lines draw only as far as the test moves the clock
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/briefing**", async (route) => {
      await held;
      await route.fulfill({ path: file });
    });
    await page.clock.install({ time: new Date("2026-12-09T13:00:00Z") });
    await page.goto("/");
    await page.clock.pauseAt(new Date("2026-12-09T13:01:00Z"));
    release();

    const chart = picture(page).locator('svg[aria-label="Championship points progression"]');
    // The page's timers run only when the clock moves: step it a frame at a time until the chart is up
    await expect(async () => {
      await page.clock.runFor(16);
      await expect(chart.locator("path.chart-line-dash")).toHaveCount(1, { timeout: 250 });
    }).toPass({ timeout: 10_000 });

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
});
