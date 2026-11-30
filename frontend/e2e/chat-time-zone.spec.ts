import { expect, test } from "@playwright/test";

// A question carries the reader's time zone, so the chat's race calendar gives session times on the reader's clock
// as well as in UTC (backend/app/rag/race_calendar.py). Tokyo is the case that matters most: Qatar's 16:00 UTC race
// is 01:00 on Monday there. The answer is a stand-in: the request never leaves the browser.
test.use({ timezoneId: "Asia/Tokyo" });

const ANSWER = "Lights out is at 01:00 on Monday, your time.";

test("a question carries the browser's time zone", async ({ page }) => {
  const bodies: unknown[] = [];
  await page.route("**/api/v1/chat", async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: `data: ${JSON.stringify({ type: "token", data: ANSWER })}\n\ndata: {"type": "done"}\n\n`,
    });
  });

  await page.goto("/chat");
  const input = page.getByPlaceholder("ASK YOUR RACE ENGINEER...").filter({ visible: true });
  await input.fill("When does the race start?");
  await input.press("Enter");

  // Each message renders twice, a desktop and a phone layout, and CSS hides one of them at each width
  await expect(page.getByText(ANSWER).filter({ visible: true })).toBeVisible();
  expect(bodies).toEqual([{ message: "When does the race start?", history: [], time_zone: "Asia/Tokyo" }]);
});
