import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test, type Page, type TestInfo } from "@playwright/test";
import { blockOutside, OUT, runOf, shoot, shotsDir, watch } from "./kit";

// A race's page: three races whose stories open differently (won from 19th; led from pole on every lap; won on the
// second-last lap), then a hand on the flag and on the result, the engineer's answers, and every state with no race to
// draw. A change to the page adds what it changes here.
const API = (info: TestInfo) => path.join(info.project.testDir, "..", "e2e", "fixtures", "api");

test.beforeEach(async ({ context, baseURL }) => {
  await blockOutside(context, new URL(baseURL ?? "http://127.0.0.1").hostname);
});

/** Abu Dhabi as it stood once it was run: the saved races-1388.json is from before it. */
const abuDhabi = (page: Page, info: TestInfo) =>
  page.route("**/api/v1/races/1388", (route) => route.fulfill({ path: path.join(API(info), "races-1388-run.json") }));

function shots(page: Page, info: TestInfo, name: string) {
  const dir = shotsDir(OUT, runOf(process.env.LOOK_RUN), info.project.name);
  mkdirSync(dir, { recursive: true });
  return (what: string) => page.screenshot({ path: path.join(dir, `race-${name}-${what}.png`) });
}

for (const { name, id } of [
  { name: "monza", id: 186 },
  { name: "singapore", id: 190 },
  { name: "abu-dhabi", id: 1388 },
]) {
  test(`race, ${name}`, async ({ page }, info) => {
    await abuDhabi(page, info);
    const problems = watch(page);
    const start = Date.now();
    await page.goto(`/races/${id}`, { waitUntil: "commit" });
    await shoot(page, info, `race-${name}`, start, problems);
  });
}

// The flag under a hand, the page's own answers, then the result: arriving, driven to a lap, and one car lit by its row
test("race, by hand", async ({ page }, info) => {
  const shot = shots(page, info, "hand");
  await page.goto("/races/186");
  await page.waitForTimeout(2600);
  const flag = page.locator("#flag");
  await flag.focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowLeft");
  await shot("1-flag-lap-38");
  await page.getByRole("button", { name: /^How did Antonelli beat/ }).click();
  await page.waitForTimeout(4000);
  await shot("2-answer-at-4s");
  await page.waitForTimeout(13_000);
  await shot("3-answer-drawn");
  await page.keyboard.press("Escape");
  await page.locator("#result").scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector("#result")?.scrollIntoView());
  await page.waitForTimeout(1500);
  await shot("4-result-arriving");
  await page.waitForTimeout(3500);
  await shot("5-result");
  const lines = page.getByRole("slider", { name: "All the cars, lap by lap" });
  await lines.focus();
  for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(700);
  await shot("6-result-by-key");
});

// A typed question: sent, answered with a picture, cut off, and refused
test("race, asking", async ({ page }, info) => {
  const shot = shots(page, info, "asking");
  let answer: "good" | "refused" = "good";
  const events = [
    { type: "sources", data: [], knowledge_level: "beginner" },
    { type: "picture", data: { kind: "gap", drivers: ["VER", "NOR"], from: 30, to: 53 } },
    ...(
      "Verstappen stopped once, on lap 28, for hard tyres, and dropped from 3rd to 7th. Norris had already changed tyres " +
      "under the red flag and never stopped again, so he was ahead for most of the second half. Verstappen was back in " +
      "front of Norris by lap 40 and finished 3rd, 4.3 seconds ahead of him."
    )
      .split(/(?<= )/)
      .map((data) => ({ type: "token", data })),
    { type: "done" },
  ];
  await page.route("**/api/v1/chat", (route) =>
    answer === "refused"
      ? route.fulfill({ status: 429, json: { detail: "busy" } })
      : route.fulfill({
          contentType: "text/event-stream",
          body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
        }),
  );
  await page.goto("/races/186");
  await page.waitForTimeout(2600);
  await page.getByRole("textbox").fill("Why did Verstappen finish ahead of Norris?");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(3000);
  await shot("1-answer-at-3s");
  await page.waitForTimeout(9000);
  await shot("2-answer-drawn");
  answer = "refused";
  await page.getByRole("textbox").fill("Who was fastest?");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  await shot("3-refused");
});

const STATES: { name: string; id: number; set: (page: Page, info: TestInfo) => Promise<unknown> }[] = [
  { name: "not-run", id: 1388, set: (page) => page.clock.install({ time: new Date("2026-12-02T16:00:00Z") }) },
  { name: "no-result", id: 1388, set: (page) => page.clock.install({ time: new Date("2026-12-06T18:00:00Z") }) },
  {
    // A race with no lap file: Monza's result, dated a year that has none
    name: "no-laps",
    id: 186,
    set: (page, info) => {
      const race = JSON.parse(readFileSync(path.join(API(info), "races-186.json"), "utf8"));
      return page.route("**/api/v1/races/186", (route) => route.fulfill({ json: { ...race, season: 1990 } }));
    },
  },
  { name: "laps-failed", id: 186, set: (page) => page.route("**/replays/**", (route) => route.fulfill({ status: 503 })) },
  { name: "failed", id: 186, set: (page) => page.route("**/api/v1/races/186", (route) => route.fulfill({ status: 503, json: {} })) },
  { name: "not-found", id: 186, set: (page) => page.route("**/api/v1/races/186", (route) => route.fulfill({ status: 404, json: {} })) },
  { name: "loading", id: 186, set: (page) => page.route("**/api/v1/races/186", () => new Promise(() => {})) },
];
for (const { name, id, set } of STATES) {
  test(`race, ${name}`, async ({ page }, info) => {
    await set(page, info);
    const shot = shots(page, info, name);
    await page.goto(`/races/${id}`);
    await page.waitForTimeout(2500);
    await shot("1");
    if (name === "no-laps") {
      await page.evaluate(() => document.querySelector("#result")?.scrollIntoView());
      await page.waitForTimeout(4200);
      await shot("2-result");
    }
  });
}
