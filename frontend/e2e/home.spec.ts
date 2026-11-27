import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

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
  const asked: { message: string; history: unknown[]; chip?: boolean }[] = [];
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
  expect(asked).toEqual([{ message: "When does the race start?", history: [], chip: true }]);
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
