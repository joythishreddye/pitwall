import { expect, test, type Page } from "@playwright/test";

// The race page's engineer. The race's own questions are answered from its laps, at once and without the chat; a typed
// one goes to the chat with this race, and the picture the chat names is drawn on the flag when it fits the race.
// Monza 2026 (race 186). The chat is always a saved stream here.

// a refused question is a failed load in the browser's console; any other error still counts
let errors: string[] = [];
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !(refused && msg.text().includes("429"))) errors.push(msg.text());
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

let refused = false;
test.beforeEach(() => {
  refused = false;
});

const flag = (page: Page) => page.locator("#flag");
const reply = (page: Page) => page.getByRole("region", { name: "The race engineer's answer" });
const HOME = "Antonelli's race, lap by lap";

async function monza(page: Page) {
  await page.goto("/races/186");
  await expect(flag(page)).toHaveAccessibleName(HOME);
}

type Event = { type: string; data?: unknown; knowledge_level?: string };
const words = (text: string): Event[] => text.split(/(?<= )/).map((data) => ({ type: "token", data }));

/** Answers the chat with these events, and keeps what it was asked. */
async function chat(page: Page, events: Event[]) {
  const asked: { message: string; race?: unknown; history: unknown[] }[] = [];
  await page.route("**/api/v1/chat", (route) => {
    asked.push(route.request().postDataJSON());
    if (refused) return route.fulfill({ status: 429, json: { detail: "busy" } });
    const all = [{ type: "sources", data: [], knowledge_level: "beginner" }, ...events, { type: "done" }];
    return route.fulfill({
      contentType: "text/event-stream",
      body: all.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  return asked;
}

async function type(page: Page, question: string) {
  await page.getByRole("textbox", { name: "Your AI race engineer" }).fill(question);
  await page.keyboard.press("Enter");
}

test("a question the page offers is answered from the laps, with no request to the chat", async ({ page }) => {
  const asked = await chat(page, words("Never."));
  await monza(page);
  await page.getByRole("button", { name: "How did Antonelli beat Russell?" }).click();
  await expect(reply(page)).toContainText("Antonelli went past Russell on lap 50.");
  await expect(flag(page)).toHaveAccessibleName("The time between Antonelli and Russell, lap by lap");
  // Escape puts the race's own picture back, and the focus on the questions
  await page.keyboard.press("Escape");
  await expect(reply(page)).toHaveCount(0);
  await expect(flag(page)).toHaveAccessibleName(HOME);
  await expect(page.getByRole("button", { name: "How did Antonelli beat Russell?" })).toBeFocused();
  // The same question typed, in its reader's own way
  await type(page, "how did antonelli beat russell");
  await expect(reply(page)).toContainText("Antonelli went past Russell on lap 50.");
  expect(asked).toEqual([]);
});

test("Next goes round the race's questions, and an empty Ask sends the one on offer", async ({ page }) => {
  await monza(page);
  const next = page.getByRole("button", { name: /^Next question/ });
  await expect(next).toHaveAccessibleName("Next question. Showing 1 of 4");
  for (const n of [2, 3, 4, 1, 2]) {
    await next.click();
    await expect(next).toHaveAccessibleName(`Next question. Showing ${n} of 4`);
  }
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(reply(page).getByRole("heading")).toHaveText("How did Antonelli win from 19th?");
});

test("a typed question goes to the chat with this race, and its picture is drawn", async ({ page }) => {
  const asked = await chat(page, [
    { type: "picture", data: { kind: "gap", drivers: ["VER", "NOR"], from: 30, to: 53 } },
    ...words("Verstappen was back in front of Norris by lap 40."),
  ]);
  await monza(page);
  await type(page, "Why did Verstappen finish ahead of Norris?");
  await expect(reply(page)).toContainText("Verstappen was back in front of Norris by lap 40.");
  await expect(flag(page)).toHaveAccessibleName("The time between Verstappen and Norris, lap by lap");
  await expect(flag(page)).toHaveAttribute("aria-valuemin", "30");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({
    message: "Why did Verstappen finish ahead of Norris?",
    race: { season: 2026, round: 13 },
    history: [],
  });
  // A second one follows on from it
  await type(page, "And Piastri?");
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1].history).toHaveLength(2);
});

test("a single lap in the chat's picture is one car's race up to it", async ({ page }) => {
  await chat(page, [{ type: "picture", data: { kind: "moment", drivers: ["HAM"], at: 3 } }, ...words("On lap 3.")]);
  await monza(page);
  await type(page, "When was the red flag?");
  await expect(flag(page)).toHaveAccessibleName("Hamilton's race, lap by lap");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "3");
});

for (const [what, picture] of [
  ["a driver who wasn't in the race", { kind: "drive", drivers: ["SEN"], from: 0, to: 53 }],
  ["a lap past the driver's last", { kind: "gap", drivers: ["ANT", "ALO"], from: 1, to: 53 }],
  ["a kind the page doesn't know", { kind: "podium", drivers: ["ANT"] }],
] as const) {
  test(`a picture naming ${what} leaves the flag as it was`, async ({ page }) => {
    await chat(page, [{ type: "picture", data: picture }, ...words("Here's the answer.")]);
    await monza(page);
    await type(page, "What happened?");
    await expect(reply(page)).toContainText("Here's the answer.");
    await expect(flag(page)).toHaveAccessibleName(HOME);
  });
}

test("an answer with nothing to draw takes the last answer's picture down as it begins", async ({ page }) => {
  await chat(page, words("Nobody knows."));
  await monza(page);
  await page.getByRole("button", { name: "How did Antonelli beat Russell?" }).click();
  await expect(flag(page)).toHaveAccessibleName("The time between Antonelli and Russell, lap by lap");
  await type(page, "What did they have for lunch?");
  await expect(reply(page)).toContainText("Nobody knows.");
  await expect(flag(page)).toHaveAccessibleName(HOME);
});

test("a typed question leaves the picture alone until its answer begins, and the hand's lap after it", async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  await page.route("**/api/v1/chat", async (route) => {
    await held;
    const all = [{ type: "sources", data: [], knowledge_level: "beginner" }, ...words("Nobody knows."), { type: "done" }];
    await route.fulfill({ contentType: "text/event-stream", body: all.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") });
  });
  await monza(page);
  await page.getByRole("button", { name: "How did Antonelli beat Russell?" }).click();
  const gap = "The time between Antonelli and Russell, lap by lap";
  await expect(flag(page)).toHaveAccessibleName(gap);
  await type(page, "What did they have for lunch?");
  await expect(reply(page).getByRole("heading")).toHaveText("What did they have for lunch?");
  await expect(flag(page)).toHaveAccessibleName(gap);
  answer();
  await expect(reply(page)).toContainText("Nobody knows.");
  await expect(flag(page)).toHaveAccessibleName(HOME);
  // The race's own picture, moved by hand, stays where it was through the next one
  await flag(page).focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("PageUp");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "5");
  await type(page, "And for dinner?");
  await expect(reply(page).getByRole("heading")).toHaveText("And for dinner?");
  await expect(reply(page)).toContainText("Nobody knows.");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "5");
});

test("a question on offer isn't lost while another's answer is still coming", async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  const asked: string[] = [];
  await page.route("**/api/v1/chat", async (route) => {
    asked.push(route.request().postDataJSON().message);
    await held;
    const all = [{ type: "sources", data: [], knowledge_level: "beginner" }, ...words("Norris."), { type: "done" }];
    await route.fulfill({ contentType: "text/event-stream", body: all.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") });
  });
  // A race not run yet: its questions go to the chat
  await page.clock.setFixedTime(new Date("2026-12-02T09:00:00Z"));
  await page.goto("/races/1388");
  await page.getByRole("button", { name: /^Who won the/ }).click();
  const second = page.getByRole("button", { name: /^What makes the/ });
  await second.click();
  await expect(second).toBeVisible();
  answer();
  await expect(reply(page)).toContainText("Norris.");
  await second.click();
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1]).toMatch(/^What makes the/);
});

test("an answer that never begins draws nothing", async ({ page }) => {
  await chat(page, [
    { type: "picture", data: { kind: "gap", drivers: ["VER", "NOR"], from: 30, to: 53 } },
    { type: "token", data: "" },
    { type: "error", data: "PitWall is busy right now." },
  ]);
  await monza(page);
  await type(page, "Why did Verstappen finish ahead of Norris?");
  await expect(reply(page).getByRole("alert")).toHaveText("PitWall is busy right now.");
  await expect(flag(page)).toHaveAccessibleName(HOME);
});

test("a refused question says so, and Retry asks it again", async ({ page }) => {
  const asked = await chat(page, words("On lap 48."));
  refused = true;
  await monza(page);
  await type(page, "Who was fastest?");
  // Next's own route announcer is an alert too, outside the answer
  await expect(reply(page).getByRole("alert")).toHaveText("I've had too many questions for now. Try again later.");
  refused = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(reply(page)).toContainText("On lap 48.");
  await expect(reply(page).getByRole("alert")).toHaveCount(0);
  expect(asked.map((a) => a.message)).toEqual(["Who was fastest?", "Who was fastest?"]);
});
