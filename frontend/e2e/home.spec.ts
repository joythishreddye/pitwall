import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The homepage: the season's tracks across the whole page under a night lens (DESIGN.md, The homepage). The briefing
// picks the point of the year, so each test serves one saved example from e2e/fixtures/api/briefing/ and sets the
// clock to its moment; the season's calendar (seasons-2026-races.json, saved before Qatar) brings the tracks and their
// winners.
//
// floor-ok: Joythish picked the Dec 13 mockup over this page's last version on Dec 22, and what only that version did went with it
// The tests that went, by group: the engineer's line (its typing, its two lines, its driver's wins lighting), race names
// in an answer pointing at their tracks, the question typing itself in, the red flashes and sweeps on a click, the
// Enter to ask chip and its pulse, the rim's pulse while the engineer thinks, the follow-up line under an answer, the
// answer covering the headline, the two-line field, the band centred under the map, the headline filling two lines at
// every width, the label kept off its track inside the lens, and the offer changing with the mouse.

test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

test.use({ timezoneId: "America/Los_Angeles" });

// ── The page's states and how a test opens them ──

/** A point of the year: its saved briefing and the moment it's served at. */
type State = readonly [example: string, at: string];
const OFF_SEASON: State = ["off-season-2026", "2026-12-13T18:00:00Z"];
const RACE_WEEK: State = ["race-week-abu-dhabi", "2026-12-03T12:00:00Z"];
const AFTER_RACE: State = ["after-race-abu-dhabi", "2026-12-07T12:00:00Z"];
const STATES = [OFF_SEASON, RACE_WEEK, AFTER_RACE];

/** The page's colours, as a browser reads them back. */
const INK = "rgb(21, 23, 27)";
const RED = "rgb(217, 0, 27)";
const RED_BULL = "rgb(54, 113, 198)";
const CONTOUR = "rgb(163, 169, 176)";
const CHALK = "rgb(230, 232, 232)";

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

const serveBriefing = (page: Page, example: string) =>
  page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ path: path.join(API(), "briefing", `${example}.json`) }),
  );

/** One point of the year, its clock fixed, with the lens open. */
async function open(page: Page, [example, at]: State) {
  await serveBriefing(page, example);
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/");
  await expect(label(page)).toHaveCSS("opacity", "1");
}

/**
 * The same on a paused clock, stopped on the map's first frame: its time moves only when the test runs it, 16ms a frame.
 * `run`: the calendar with every race run, on which the off-season opens on round 13.
 */
async function openPaused(page: Page, [example, at]: State, { run = false } = {}) {
  await serveBriefing(page, example);
  if (run) {
    await page.route("**/api/v1/seasons/2026/races**", (route) =>
      route.fulfill({ path: path.join(API(), "seasons-2026-races-final.json") }),
    );
  }
  const t0 = Date.parse(at);
  await page.clock.install({ time: t0 });
  await page.clock.pauseAt(t0 + 1000);
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // The data comes over the network and the page hears of it on timers: a millisecond at a time until the lens's
  // first frame, which writes its place on the night map
  await expect(async () => {
    await page.clock.runFor(1);
    await expect(page.locator("[data-night-tracks][style]")).toBeAttached({ timeout: 50 });
  }).toPass({ intervals: [25], timeout: 15_000 });
}

/**
 * Wait on a paused clock. The page's time moves on by `ms` as it would, but only the last `frames` ms are drawn frame
 * by frame: enough for the lens to come to rest, and drawing a whole quiet wait takes most of a second of real time.
 */
async function wait(page: Page, ms: number, frames = 1200) {
  if (ms > frames) await page.clock.fastForward(ms - frames);
  await page.clock.runFor(Math.min(ms, frames));
}

/** The chat answers `text`, once `until` is done. Returns what it was asked, in order. */
async function chatSays(page: Page, text: string, until: Promise<void> = Promise.resolve()) {
  const asked: string[] = [];
  await page.route("**/api/v1/chat", async (route) => {
    asked.push((route.request().postDataJSON() as { message: string }).message);
    await until;
    const events = [{ type: "token", data: text }, { type: "done" }];
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  return asked;
}
/** The engineer's saved answers, by question. */
const SAVED: Record<string, string> = JSON.parse(
  readFileSync(path.join(process.cwd(), "lib/constants/race-answers.json"), "utf8"),
)["2026"];
const LONG_ANSWER = "The race came down to the last stint. ".repeat(24);

/** A promise and the call that settles it, to hold a request back. */
function gate() {
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  return { held, release };
}

// ── The page's parts ──

const outlines = (page: Page) => page.locator("[data-day-tracks] path[data-round]");
const label = (page: Page) => page.locator("[data-lens-label]");
/** The one race the label shows (the others are in the page, hidden). */
const named = (page: Page) => page.locator("[data-lens-label] > div:not([hidden])");
const rim = (page: Page) => page.locator("[data-lens-ring]");
/** A round's button in the keyboard's list. */
const track = (page: Page, round: number) => page.getByRole("button", { name: new RegExp(`^Round ${round}, `) });
/** The hint this width shows: a phone has its own. */
const hint = (page: Page) => page.locator("[data-hint]").filter({ visible: true });
const ask = (page: Page) => page.locator("#ask");
const box = (page: Page) => page.getByRole("textbox", { name: "Ask the race engineer" });
const send = (page: Page) => page.locator("#ask button[type='submit']");
/** The answer's place in the box: always in the page, closed (inert and no height) until there's one to show. */
const thread = (page: Page) => page.locator("[data-thread]");
const hide = (page: Page) => page.getByRole("button", { name: "Hide the answer" });

const expectOpen = (page: Page) => expect(thread(page)).not.toHaveAttribute("inert");
async function expectClosed(page: Page) {
  await expect(thread(page)).toHaveAttribute("inert");
  await expect.poll(() => thread(page).evaluate((el) => el.clientHeight)).toBe(0);
  await expect(hide(page)).toHaveCount(0);
}

interface Spot {
  round: number;
  x: number;
  y: number;
}

/** Every track's middle in the window, in the order they're laid out (a phone's column puts the parked race first). */
function spots(page: Page): Promise<Spot[]> {
  return page.locator("[data-track-list] button").evaluateAll((buttons) =>
    buttons.map((b) => {
      const { left, top } = b.getBoundingClientRect();
      return { round: Number(b.textContent?.match(/^Round (\d+)/)?.[1]), x: left, y: top };
    }),
  );
}
async function spot(page: Page, round: number): Promise<Spot> {
  const found = (await spots(page)).find((s) => s.round === round);
  if (!found) throw new Error(`no round ${round} on the map`);
  return found;
}

/** Scroll a phone's page there, and wait for the browser's own scroll event: the lens goes by it. */
function scrollPage(page: Page, top: number) {
  return page.evaluate(
    (to) =>
      new Promise<void>((done) => {
        const from = scrollY;
        scrollTo({ top: to, behavior: "instant" });
        if (scrollY === from) done();
        else addEventListener("scroll", () => done(), { once: true });
      }),
    top,
  );
}

/** A track's middle in the window; on a phone the page is first scrolled to put it where the lens is, 42% down. */
async function bring(page: Page, round: number): Promise<Spot> {
  if (phone(page)) {
    const { y } = await spot(page, round);
    const { top, tall } = await page.evaluate(() => ({ top: scrollY, tall: innerHeight }));
    await scrollPage(page, top + y - tall * 0.42);
  }
  return spot(page, round);
}

/**
 * Resize the window and wait until the map is laid out for all of it. The browser takes a new size width first, then
 * height, so a laptop's map lays out twice; a phone's is as tall as its column, whatever the window's height.
 */
async function resize(page: Page, { width, height }: { width: number; height: number }) {
  await page.setViewportSize({ width, height });
  await expect(page.locator("[data-day-tracks]")).toHaveAttribute(
    "viewBox",
    width < 760 ? new RegExp(`^0 0 ${width} `) : `0 0 ${width} ${height}`,
  );
  // With reduced motion every style still takes a hundredth of a millisecond to change, so for a frame after the
  // layout the tracks are drawn where the last one had them, and a click measured then lands on another track
  await expect.poll(() => offPlace(page), "every track drawn where the layout puts it").toBeLessThan(1);
}

/** How far the track drawn furthest from its place in the layout is from it. */
function offPlace(page: Page): Promise<number> {
  return page.evaluate(() => {
    const map = document.querySelector("[data-map-field]")?.getBoundingClientRect();
    if (!map) throw new Error("no map on the page");
    const buttons = [...document.querySelectorAll<HTMLElement>("[data-track-list] button")];
    return Math.max(
      ...buttons.map((b) => {
        const { left, top } = b.getBoundingClientRect();
        return Math.hypot(left - map.left - parseFloat(b.style.left), top - map.top - parseFloat(b.style.top));
      }),
    );
  });
}

async function clickTrack(page: Page, round: number) {
  const { x, y } = await bring(page, round);
  await page.mouse.click(x, y);
}

interface Lens {
  /** Its middle in the window, and its radius. */
  x: number;
  y: number;
  r: number;
  /** The round its label names. */
  named: number;
  /** The rounds whose tracks are nearest: two of them when it's midway, to within what the page rounds its place to. */
  nearest: number[];
  /** How far it is from the nearest track's middle; stopped under the top bar's words, how far to its side. */
  apart: number;
  /** The label is at full strength with one race in it. */
  shown: boolean;
  /** Its ring is against the top bar's wordmark or links, which it never goes over. */
  stopped: boolean;
}

/** The lens as the page shows it now, read from the night map it's a hole onto. */
function lens(page: Page): Promise<Lens> {
  return page.evaluate(() => {
    const night = document.querySelector<SVGSVGElement>("[data-night-tracks]");
    const tag = document.querySelector<HTMLElement>("[data-lens-label]");
    const map = document.querySelector("[data-map-field]")?.getBoundingClientRect();
    // circle(R at X Y), in the field's own pixels
    const [r, x, y] = (night?.style.clipPath.match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
    if (!tag || !map || y === undefined) throw new Error("no lens on the page");
    // Its ring, 5px outside it, against the wordmark's box or the links', each taken to run to the window's side
    const stopped = ["header > a", "header > nav"].some((part, i) => {
      const b = document.querySelector(part)?.getBoundingClientRect();
      if (!b?.width) return false;
      const aside = i ? b.left - map.left - x : map.left + x - b.right;
      return Math.abs(Math.hypot(Math.max(0, aside), map.top + y - b.bottom) - r - 5) < 1;
    });
    const tracks = [...document.querySelectorAll<HTMLElement>("[data-track-list] button")].map((b) => {
      const [across, down] = [parseFloat(b.style.left) - x, parseFloat(b.style.top) - y];
      return {
        round: Number(b.textContent?.match(/^Round (\d+)/)?.[1]),
        away: Math.hypot(across, down),
        off: Math.hypot(across, stopped && down < 0 ? 0 : down),
      };
    });
    const nearest = Math.min(...tracks.map((t) => t.away));
    const rows = [...tag.children].filter((row) => row.getClientRects().length > 0);
    return {
      x: map.left + x,
      y: map.top + y,
      r,
      named: Number(tag.dataset.track),
      nearest: tracks.filter((t) => t.away - nearest < 0.3).map((t) => t.round),
      apart: Math.min(...tracks.map((t) => t.off)),
      shown: rows.length === 1 && getComputedStyle(tag).opacity === "1",
      stopped,
    };
  });
}

/**
 * Wait until the lens rests on a round's track. In a small window it can stop up to 20px short of an outer track, where
 * that race's label still fits inside it.
 */
const expectLensOn = (page: Page, round: number) =>
  expect.poll(async () => {
    const l = await lens(page);
    const side = Math.min(l.x, (page.viewportSize()?.width ?? 0) - l.x);
    return l.apart < (side < l.r ? 20 : 1) ? l.named : `moving, near ${l.named}`;
  }).toBe(round);

/** The top bar's words the lens or its ring is over, and by how much: "" when they're all clear of it. */
function overTheBar(page: Page): Promise<string> {
  return page.evaluate(() => {
    const ring = document.querySelector("[data-lens-ring]")?.getBoundingClientRect();
    if (!ring) throw new Error("no lens on the page");
    const [x, y, r] = [ring.left + ring.width / 2, ring.top + ring.height / 2, ring.width / 2];
    return [...document.querySelectorAll("header a")]
      .flatMap((a) => {
        const words = document.createRange();
        words.selectNodeContents(a);
        const b = words.getBoundingClientRect();
        const near = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
        return b.width > 0 && near < r ? [`${a.textContent} by ${Math.ceil(r - near)}px`] : [];
      })
      .join(", ");
  });
}

/** What stops the lens's label being read where it is now: "" when it's whole inside the lens with nothing over it. */
function labelTrouble(page: Page): Promise<string> {
  return page.evaluate(() => {
    const tag = document.querySelector<HTMLElement>("[data-lens-label]");
    if (!tag || getComputedStyle(tag).opacity !== "1") return "not shown";
    const { top, bottom } = tag.getBoundingClientRect();
    // The letters' own sides: a name on two lines leaves its box wider than they are
    const l = { left: Infinity, right: -Infinity, top, bottom };
    // Each line's letters inside the night, not over its band or on the light page
    const night = document.querySelector<SVGSVGElement>("[data-night-tracks]");
    const map = document.querySelector("[data-map-field]")?.getBoundingClientRect();
    const [r, x, y] = (night?.style.clipPath.match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
    if (!map || y === undefined) return "no lens";
    for (const line of tag.querySelectorAll(":scope > div:not([hidden]) :is(span, b, em, li)")) {
      const letters = document.createRange();
      letters.selectNodeContents(line);
      const b = letters.getBoundingClientRect();
      l.left = Math.min(l.left, b.left);
      l.right = Math.max(l.right, b.right);
      const far = Math.max(
        ...[b.left, b.right].flatMap((cx) =>
          [b.top, b.bottom].map((cy) => Math.hypot(cx - map.left - x, cy - map.top - y)),
        ),
      );
      if (far > r + 0.5) return `"${line.textContent}" ${Math.ceil(far - r)}px out of the lens`;
    }
    const meets = (o: { left: number; right: number; top: number; bottom: number }) =>
      o.left < l.right && o.right > l.left && o.top < l.bottom && o.bottom > l.top;
    const past = Math.max(-l.left, l.right - innerWidth, -l.top, l.bottom - innerHeight);
    if (past > 0) return `${Math.ceil(past)}px past the window's edge`;
    const asks = document.getElementById("ask")?.getBoundingClientRect();
    if (asks && meets(asks)) return `${Math.ceil(l.bottom - asks.top)}px under the ask box`;
    const h1 = document.querySelector("h1");
    if (h1) {
      const words = document.createRange();
      words.selectNodeContents(h1);
      const { left, right } = words.getBoundingClientRect();
      const { top, bottom } = h1.getBoundingClientRect();
      // The headline's capitals start a tenth of its size under its own box's top (its lines are set tight)
      if (meets({ left, right, bottom, top: top + parseFloat(getComputedStyle(h1).fontSize) * 0.1 })) return "on the headline";
    }
    return "";
  });
}

// ── The three points of the year ──

test("off-season: the season's 23 tracks, one headline, one line and the ask box, and nothing calls the chat", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, OFF_SEASON);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The 2026 season, track by track.");
  await expect(hint(page)).toHaveText(
    phone(page)
      ? "Scroll through the season to see who won where. Tap a track to ask about it."
      : "Move over a track to see who won there. Tap one to ask about it.",
  );
  await expect(outlines(page)).toHaveCount(23);
  const list = page.getByRole("list", { name: "The 2026 season's races" }).getByRole("button");
  await expect(list).toHaveCount(23);
  await expect(list.first()).toHaveText("Round 1, Australian Grand Prix: won by Russell from pole");
  await expect(track(page, 22)).toHaveText("Round 22, Qatar Grand Prix: raced Sun 29 Nov");
  await expect(box(page)).toHaveAttribute("placeholder", "How did Antonelli win the 2026 title?");
  await page.waitForLoadState("networkidle");
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
  await expect(page).toHaveScreenshot("home-off-season.png", { fullPage: true });
});

test("race week: the lens is on the next race with a countdown, and a click on it puts last year's question in the box", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, RACE_WEEK);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Abu Dhabi, this Sunday.");
  await expect(hint(page)).toHaveText(
    phone(page)
      ? "The last race of 2026. Scroll on to see who won the first 21."
      : "The last race of 2026. Move over the other tracks to see who won there.",
  );
  await expectLensOn(page, 23);
  await expect(named(page)).toContainText("Round 23, Sun 6 Dec");
  await expect(named(page)).toContainText("Abu Dhabi GP");
  await expect(named(page)).toContainText("Lights out in 3d 01:00:00");
  await expect(box(page)).toHaveAttribute("placeholder", "What happened in Abu Dhabi last year?");
  await expect(page).toHaveScreenshot("home-race-week.png", { fullPage: true });
  await clickTrack(page, 23);
  await expect(box(page)).toHaveValue("What happened in Abu Dhabi last year?");
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("after a race: its podium is in the lens, and a click on it asks how its winner did it", async ({ page }) => {
  const seen = watch(page);
  await open(page, AFTER_RACE);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Verstappen wins in Abu Dhabi.");
  await expect(hint(page)).toHaveText("From pole, in the last race of 2026. Tap any track to ask about it.");
  await expectLensOn(page, 23);
  await expect(named(page).locator("li")).toHaveText(["1Verstappen", "2Antonelli", "3Leclerc"]);
  await expect(page).toHaveScreenshot("home-after-race.png", { fullPage: true });
  await clickTrack(page, 23);
  await expect(box(page)).toHaveValue("How did Verstappen win the Abu Dhabi Grand Prix from pole?");
  expect(seen.chat).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("the headline's edge in the page's colour cuts none of its own letters", async ({ page }) => {
  await open(page, AFTER_RACE);
  // With the map away the edge is the page's colour on the page, so taking it away too must change nothing
  await page.addStyleTag({ content: "[data-map-field] { visibility: hidden }" });
  const words = page.locator("[data-words]");
  await expect(page.locator("[data-headline-edge]")).toHaveAttribute("data-headline-edge", "Verstappen wins in Abu Dhabi.");
  const edged = await words.screenshot();
  await page.addStyleTag({ content: "[data-headline-edge] { visibility: hidden }" });
  const bare = await words.screenshot();
  // The furthest any pixel is apart; blending the page's colour over itself can round a level or two off
  const apart = await page.evaluate(
    async (shots) => {
      const [a, b] = await Promise.all(
        shots.map(async (src) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("no canvas");
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      let most = a.length === b.length ? 0 : 255;
      for (let i = 0; i < Math.min(a.length, b.length); i++) most = Math.max(most, Math.abs(a[i] - b[i]));
      return most;
    },
    [edged, bare].map((png) => `data:image/png;base64,${png.toString("base64")}`),
  );
  expect(apart, "the headline is the same with and without its edge").toBeLessThan(8);
});

test("race week past the briefing's validUntil, with no fresh one, stops saying the race is on", async ({ page }) => {
  const saved = JSON.parse(readFileSync(path.join(API(), "briefing", "race-week-abu-dhabi.json"), "utf8")) as object;
  await page.route("**/api/v1/briefing**", (route) =>
    route.fulfill({ json: { ...saved, phase: "under_way", validUntil: "2026-12-06T15:00:00Z" } }),
  );
  // While the race runs, the page says so
  await page.clock.setFixedTime(new Date("2026-12-06T14:00:00Z"));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Abu Dhabi: the race is on.");
  await expect(named(page)).toContainText("Race under way");
  await page.clock.setFixedTime(new Date("2026-12-06T18:00:00Z"));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Abu Dhabi: checking for the latest.");
  await expect(named(page).locator("em")).toHaveText("Checking for the latest…");
});

// ── Loading and failing ──

test("while the season loads the ask box takes a question, and it stays where it is when the season comes", async ({
  page,
}) => {
  const seen = watch(page);
  const briefing = gate();
  await page.route("**/api/v1/briefing**", async (route) => {
    await briefing.held;
    await route.fulfill({ path: path.join(API(), "briefing", `${OFF_SEASON[0]}.json`) });
  });
  await page.clock.setFixedTime(new Date(OFF_SEASON[1]));
  await page.goto("/");
  await expect(page.getByText("LOADING THE SEASON")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  // Plain words until the season is in, which an empty Ask doesn't send
  await expect(box(page)).toHaveAttribute("placeholder", "Ask anything about Formula 1");
  await send(page).click();
  await expect(box(page)).toBeFocused();
  await box(page).fill("Who won the 2026 title?");
  const before = await ask(page).boundingBox();
  briefing.release();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(label(page)).toHaveCSS("opacity", "1");
  await expect(box(page)).toHaveValue("Who won the 2026 title?");
  expect(seen.chat).toEqual([]);
  expect(await ask(page).boundingBox()).toEqual(before);
});

test("a briefing that keeps failing shows its notice in the map's place, with the ask box still there", async ({
  page,
}) => {
  await page.route("**/api/v1/briefing**", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
  await page.clock.setFixedTime(new Date(OFF_SEASON[1]));
  await page.goto("/");
  await expect(page.getByTestId("data-link-down")).toBeVisible({ timeout: 15_000 });
  await expect(box(page)).toBeVisible();
});

test("a calendar that keeps failing shows one notice through its retries, then stops asking", async ({ page }) => {
  test.setTimeout(60_000);
  // A second of the page's time at once: its timers fire, and the map draws one frame of it, not sixty
  const seconds = async (n: number) => {
    for (let i = 0; i < n; i++) await page.clock.fastForward(1000);
  };
  let asked = 0;
  await page.route("**/api/v1/seasons/2026/races**", (route) => {
    asked++;
    return route.fulfill({ status: 500, json: { detail: "down" } });
  });
  await serveBriefing(page, OFF_SEASON[0]);
  await page.clock.install({ time: new Date(OFF_SEASON[1]) });
  await page.goto("/");
  const notice = page.getByTestId("data-link-down");
  await expect(notice).toBeVisible();
  // Four automatic retries, 15 seconds apart; the notice stays up through each one, so its count isn't restarted
  for (let i = 1; i <= 4; i++) {
    await seconds(16);
    await expect.poll(() => asked).toBe(1 + i);
    await expect(notice).toContainText(/Retrying in|Still no signal/);
  }
  await expect(notice).toContainText("Still no signal");
  await expect(box(page)).toBeVisible();
  // Two more retry intervals pass with no request
  await seconds(31);
  expect(asked).toBe(5);
});

test("a season with no tracks on file says so instead of drawing an empty map", async ({ page }) => {
  const seen = watch(page);
  await page.route("**/api/v1/seasons/2026/races**", (route) => route.fulfill({ json: [] }));
  await serveBriefing(page, OFF_SEASON[0]);
  await page.clock.setFixedTime(new Date(OFF_SEASON[1]));
  await page.goto("/");
  await expect(page.getByText("The 2026 season's tracks aren't on file yet.")).toBeVisible();
  await expect(box(page)).toBeVisible();
  expect(seen.errors).toEqual([]);
});

// ── The map ──

test("the map is ink: only race week's own track is red, and only a run race's own is its winner's colour", async ({
  page,
}) => {
  for (const [state, own] of [
    [OFF_SEASON, INK],
    [RACE_WEEK, RED],
    [AFTER_RACE, RED_BULL],
  ] as const) {
    await open(page, state);
    const lines = await outlines(page).evaluateAll((paths) =>
      paths.map((p) => {
        const { stroke, strokeOpacity, opacity } = getComputedStyle(p);
        return { round: Number(p.getAttribute("data-round")), line: `${stroke} ${strokeOpacity} ${opacity}` };
      }),
    );
    lines.sort((a, b) => a.round - b.round);
    const expected = Array.from({ length: 23 }, (_, i) => ({ round: i + 1, line: `${i === 22 ? own : INK} 1 1` }));
    expect(lines, state[0]).toEqual(expected);
  }
});

test("five contour rings run round every track, in one grey at full strength", async ({ page }) => {
  await open(page, OFF_SEASON);
  const rings = await page.locator("[data-day-tracks]").evaluate((svg) =>
    // An outline's group holds one path; a ring's holds every track's
    [...svg.children]
      .filter((group) => group.children.length > 1)
      .map((ring) => {
        const paths = [...ring.querySelectorAll("path")];
        const strength = [svg, ring, ...ring.children, ...paths].map((el) => Number(getComputedStyle(el).opacity));
        return {
          tracks: ring.children.length,
          // The grey, then the page's own colour over it, so only the grey's two edges show
          strokes: [...new Set(paths.map((p) => `${getComputedStyle(p).stroke} ${getComputedStyle(p).strokeOpacity}`))],
          faintest: Math.min(...strength),
        };
      }),
  );
  expect(rings).toEqual(Array(5).fill({ tracks: 23, strokes: [`${CONTOUR} 1`, `${CHALK} 1`], faintest: 1 }));
});

test("on a laptop the page is exactly one window tall with its credit on it, and no size scrolls sideways", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const own = page.viewportSize() ?? { width: 1440, height: 900 };
  const sizes = own.width === 1440 ? [own, { width: 1910, height: 950 }] : [own];
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const state of STATES) {
      const where = `${size.width}x${size.height} ${state[0]}`;
      await open(page, state);
      const fit = await page.evaluate(() => ({
        down: document.documentElement.scrollHeight - innerHeight,
        across: document.documentElement.scrollWidth - innerWidth,
        credit: document.querySelector("footer")?.getBoundingClientRect().height ?? 0,
      }));
      expect(fit.across, `${where}: sideways`).toBeLessThanOrEqual(0);
      if (phone(page)) continue;
      expect(fit.down, `${where}: down`).toBe(0);
      await expect(page.getByRole("contentinfo")).toBeInViewport({ ratio: 0.99 });
      // One line of 13px text and its room under it
      expect(fit.credit, `${where}: the credit's one line`).toBeLessThan(40);
    }
  }
});

test("with reduced motion the map is drawn and the lens open at once, and it doesn't tour the season", async ({ page }) => {
  await openPaused(page, OFF_SEASON, { run: true });
  const first = phone(page) ? 1 : 13;
  await page.clock.runFor(32);
  expect(await outlines(page).evaluateAll((ps) => ps.filter((p) => parseFloat(getComputedStyle(p).strokeDashoffset)).length)).toBe(0);
  const opened = await lens(page);
  expect(opened).toMatchObject({ named: first, shown: true });
  await expect(rim(page)).toHaveCSS("opacity", "0.9");
  await wait(page, 12_000, 32);
  expect(await lens(page)).toEqual(opened);
});

test("race week opens on its race, first in a phone's column, and the ask box stays in view down the page", async ({
  page,
}) => {
  await open(page, RACE_WEEK);
  await expectLensOn(page, 23);
  await expect(label(page)).toBeInViewport({ ratio: 0.99 });
  if (phone(page)) expect((await spots(page)).slice(0, 3).map((s) => s.round)).toEqual([23, 1, 2]);
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(phone(page) ? 1500 : 0);
  await expect(ask(page)).toBeInViewport({ ratio: 0.99 });
});

test("on a phone the scroll takes the lens from the first track to the last, near the same height on the screen", async ({
  page,
}) => {
  if (!phone(page)) return;
  await open(page, OFF_SEASON);
  await expectLensOn(page, 1);
  const { end, tall } = await page.evaluate(() => ({
    end: document.documentElement.scrollHeight - innerHeight,
    tall: innerHeight,
  }));
  let last = 1;
  for (const part of [0.25, 0.5, 0.75]) {
    await scrollPage(page, end * part);
    // The scroll reaches the lens in the page's next frame, and it settles on a track further down
    await expect
      .poll(async () => {
        const { apart, named: round } = await lens(page);
        return apart < 1 ? round : 0;
      })
      .toBeGreaterThan(last);
    const l = await lens(page);
    last = l.named;
    // 42% down the screen, give or take the half row it settles by and the little it drifts by the column's end
    expect(Math.abs(l.y / tall - 0.42), `${part} of the way down`).toBeLessThan(0.2);
  }
  await scrollPage(page, end);
  await expectLensOn(page, 23);
});

// ── The map in motion ──

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("each outline draws itself in over 1.3 seconds, 45ms after the round before", async ({ page }) => {
    await openPaused(page, OFF_SEASON);
    const draws = await outlines(page).evaluateAll((paths) =>
      paths.map((p) => {
        const s = getComputedStyle(p);
        return {
          round: Number(p.getAttribute("data-round")),
          name: s.animationName,
          lasts: Math.round(parseFloat(s.animationDuration) * 1000),
          waits: Math.round(parseFloat(s.animationDelay) * 1000),
        };
      }),
    );
    expect(draws).toEqual(
      Array.from({ length: 23 }, (_, i) => ({ round: i + 1, name: "map-draw", lasts: 1300, waits: (i + 1) * 45 })),
    );
    // How much of its line each round still has to draw, at a moment of the draw
    const left = (ms: number) =>
      outlines(page).evaluateAll((paths, at) => {
        const animations = paths.map((p) => p.getAnimations()[0]);
        for (const a of animations) {
          a.pause();
          a.currentTime = at;
        }
        return paths.map((p) => parseFloat(getComputedStyle(p).strokeDashoffset));
      }, ms);
    expect(await left(0)).toEqual(Array(23).fill(1));
    // As the lens opens the first rounds are whole and the last is still on its way
    const opening = await left(1500);
    expect(opening[0]).toBe(0);
    expect(opening[22]).toBeGreaterThan(0);
    expect(opening[22]).toBeLessThan(1);
    expect(await left(23 * 45 + 1300)).toEqual(Array(23).fill(0));
  });

  test("the lens opens 1.5 seconds in, and its label is there once it has room", async ({ page }) => {
    await openPaused(page, OFF_SEASON, { run: true });
    const first = phone(page) ? 1 : 13;
    await page.clock.runFor(1440);
    await expect(rim(page)).toHaveCSS("opacity", "0");
    await expect(label(page)).toHaveCSS("opacity", "0");
    await page.clock.runFor(80);
    await expect(rim(page)).toHaveCSS("opacity", "0.9");
    await page.clock.runFor(500);
    expect(await lens(page)).toMatchObject({ named: first, nearest: [first], shown: true });
  });

  test("the loader fades in only once the season has taken 0.6 seconds", async ({ page }) => {
    await page.route("**/api/v1/briefing**", () => new Promise(() => {}));
    await page.goto("/");
    const loader = page.locator("[data-map-wait] > div");
    await expect(loader).toContainText("LOADING THE SEASON");
    const at = (ms: number) =>
      loader.evaluate((el, time) => {
        const fade = el.getAnimations()[0];
        fade.pause();
        fade.currentTime = time;
        return Number(getComputedStyle(el).opacity);
      }, ms);
    expect(await at(0)).toBe(0);
    expect(await at(590)).toBe(0);
    expect(await at(800)).toBe(1);
  });

  test("in every frame, at 600px a second and in a flick, the label names the track nearest the lens, fully shown", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openPaused(page, OFF_SEASON);
    const tracks = await spots(page);
    const wrong: string[] = [];
    const seen: number[] = [];
    const frame = async (when: string) => {
      await page.clock.runFor(16);
      const l = await lens(page);
      if (seen.at(-1) !== l.named) seen.push(l.named);
      if (!l.shown || !l.nearest.includes(l.named)) {
        wrong.push(`${when}: names ${l.named}, nearest ${l.nearest.join(" and ")}${l.shown ? "" : ", not fully shown"}`);
      }
    };
    // 600px a second is 9.6px in each 16ms frame
    const STEP = 9.6;

    if (phone(page)) {
      // A phone's lens goes by the scroll
      await page.clock.runFor(2500);
      for (let i = 1; i <= 150; i++) {
        await scrollPage(page, i * STEP);
        await frame(`scrolled ${Math.round(i * STEP)}px`);
      }
      // Track by track, none skipped
      expect(seen.length).toBeGreaterThan(4);
      expect(seen).toEqual(seen.map((_, i) => i + 1));
      for (const top of [2200, 3100, 3700, 4000]) {
        await scrollPage(page, top);
        await frame(`flicked to ${top}px`);
      }
      for (let i = 1; i <= 40; i++) await frame(`${i} frames after the flick`);
      expect(wrong).toEqual([]);
      return;
    }

    // Along the top row, from its first track to its last
    const row = tracks.filter((t) => Math.abs(t.y - tracks[0].y) < 40);
    const [from, to] = [row[0], row[row.length - 1]];
    await page.mouse.move(from.x, from.y);
    await page.clock.runFor(2500);
    for (let x = from.x; x < to.x; x += STEP) {
      await page.mouse.move(x, from.y);
      await frame(`the mouse at ${Math.round(x)}px`);
    }
    for (let i = 1; i <= 40; i++) await frame(`${i} frames after it stopped`);
    expect(seen).toEqual(row.map((t) => t.round));
    // And across the whole map in three frames, to the last row's first track, over tracks all the way
    const foot = Math.max(...tracks.map((t) => t.y));
    const end = tracks.find((t) => foot - t.y < 40) ?? tracks[0];
    for (const part of [0.3, 0.7, 1]) {
      await page.mouse.move(to.x + (end.x - to.x) * part, from.y + (end.y - from.y) * part);
      await frame(`${part} of the way through the flick`);
    }
    for (let i = 1; i <= 40; i++) await frame(`${i} frames after the flick`);
    expect(seen.at(-1)).toBe(end.round);
    expect(wrong).toEqual([]);
  });

  test("a mouse resting in a gap between tracks has the lens on it, to a pixel, for as long as it rests", async ({ page }) => {
    if (phone(page)) return;
    await openPaused(page, OFF_SEASON);
    const tracks = await spots(page);
    const cols = tracks.filter((t) => Math.abs(t.y - tracks[0].y) < 40).length;
    const middle = (some: Spot[]) => ({
      x: some.reduce((n, t) => n + t.x, 0) / some.length,
      y: some.reduce((n, t) => n + t.y, 0) / some.length,
    });
    for (const gap of [
      middle([tracks[1], tracks[2]]),
      middle([tracks[2], tracks[3], tracks[cols + 2], tracks[cols + 3]]),
    ]) {
      await page.mouse.move(gap.x, gap.y);
      for (const ms of [2000, 3000]) {
        await wait(page, ms);
        const l = await lens(page);
        expect(Math.hypot(l.x - gap.x, l.y - gap.y)).toBeLessThan(1);
        expect(l.nearest).toContain(l.named);
        expect(l.shown).toBe(true);
      }
    }
  });

  test("off-season, the lens moves on a round every 3.5 seconds, and waits longer once the mouse has moved it", async ({
    page,
  }) => {
    await openPaused(page, OFF_SEASON, { run: true });
    const at = async () => (await lens(page)).named;
    if (phone(page)) {
      // A phone's lens goes by the scroll alone
      await wait(page, 8000);
      expect(await at()).toBe(1);
      return;
    }
    await wait(page, 3400);
    expect(await at()).toBe(13);
    await page.clock.runFor(400);
    expect(await at()).toBe(14);
    await wait(page, 3000);
    expect(await at()).toBe(14);
    await page.clock.runFor(500);
    expect(await at()).toBe(15);
    const { x, y } = await spot(page, 1);
    await page.mouse.move(x, y);
    await wait(page, 9000);
    expect(await at()).toBe(1);
    // Then the tour goes on from where it was
    await wait(page, 1500);
    expect(await at()).toBe(16);
  });

  for (const [when, state] of [
    ["in race week", RACE_WEEK],
    ["after a race", AFTER_RACE],
  ] as const) {
    test(`${when} the lens is the same size on its race as on any other, and goes back to it 3.5 seconds after the mouse rests elsewhere`, async ({
      page,
    }) => {
      await openPaused(page, state);
      await wait(page, 3000);
      const home = await lens(page);
      expect(home).toMatchObject({ named: 23, shown: true });
      if (phone(page)) {
        // A phone's lens stays with the scroll
        await scrollPage(page, 900);
        await wait(page, 6000);
        const away = await lens(page);
        expect(away.named).not.toBe(23);
        expect(home.r).toBeCloseTo(away.r, 0);
        return;
      }
      const { x, y } = await spot(page, 1);
      await page.mouse.move(x, y);
      await wait(page, 1500);
      const away = await lens(page);
      expect(away.named).toBe(1);
      expect(home.r).toBeCloseTo(away.r, 0);
      await wait(page, 1900);
      expect((await lens(page)).named).toBe(1);
      await wait(page, 1500);
      const back = await lens(page);
      expect(back.named).toBe(23);
      expect(back.apart).toBeLessThan(1);
    });
  }

  test("race week: the mouse leaving for the ask box sends the lens back to the race in a second, and can't move it", async ({
    page,
  }) => {
    if (phone(page)) return;
    await openPaused(page, RACE_WEEK);
    const { x, y } = await spot(page, 1);
    await page.mouse.move(x, y);
    await wait(page, 2500);
    const b = await ask(page).boundingBox();
    if (!b) throw new Error("no ask box");
    await page.mouse.move(b.x + 60, b.y + 40);
    await page.clock.runFor(900);
    const left = await lens(page);
    expect(left.named).toBe(1);
    expect(left.apart).toBeLessThan(1);
    await page.mouse.move(b.x + 200, b.y + 60);
    await page.clock.runFor(1200);
    const back = await lens(page);
    expect(back.named).toBe(23);
    expect(back.apart).toBeLessThan(1);
  });

  test("race week: a resize just after the mouse leaves still brings the lens back to the race", async ({ page }) => {
    if (phone(page)) return;
    await openPaused(page, RACE_WEEK);
    const { x, y } = await spot(page, 1);
    await page.mouse.move(x, y);
    await wait(page, 2500);
    const b = await ask(page).boundingBox();
    if (!b) throw new Error("no ask box");
    // Over the box before and after: it moves right with the window's edge
    await page.mouse.move(b.x + 300, b.y + 40);
    const size = page.viewportSize() ?? { width: 1440, height: 900 };
    await resize(page, { width: size.width + 160, height: size.height });
    await wait(page, 2500);
    expect((await lens(page)).named).toBe(23);
  });

  // This width's own window, then a big laptop's, where the lens reaches furthest over the top row, and two short ones,
  // the tablet's with rows so low that a lens kept under the words is nearer the next row's tracks
  for (const [from, size] of [
    [null, null],
    [1440, { width: 1910, height: 950 }],
    [1440, { width: 1280, height: 640 }],
    [768, { width: 768, height: 640 }],
  ] as const) {
    test(`the lens never covers the top bar's words, on the tracks under them or with the mouse on its way to one${size ? `, at ${size.width}x${size.height}` : ""}`, async ({
      page,
    }) => {
      if (phone(page) || (from && page.viewportSize()?.width !== from)) return;
      await openPaused(page, OFF_SEASON);
      if (size) await resize(page, size);
      await wait(page, 2500);
      const covered: string[] = [];
      const check = async (where: string) => {
        const what = await overTheBar(page);
        if (what) covered.push(`${where}: ${what}`);
      };
      const tracks = await spots(page);
      const row = tracks.filter((t) => Math.abs(t.y - tracks[0].y) < 40);
      // The third track has nothing over it; the wordmark is over the first, the links over the last two
      let usual = 0;
      for (const { round, x, y } of [row[2], row[0], ...row.slice(-2)]) {
        await page.mouse.move(x, y);
        await wait(page, 800);
        await check(`on round ${round}`);
        const l = await lens(page);
        expect(l).toMatchObject({ named: round, shown: true });
        expect(l.apart, `beside round ${round}`).toBeLessThan(1);
        expect(await labelTrouble(page), `round ${round}'s label`).toBe("");
        // The words stay on their own track, not on the row under it: about as high as on a track the lens is centred
        // on (in a small lens a wider line sits a few px higher)
        const foot = await label(page).evaluate((el) => el.getBoundingClientRect().bottom);
        if (round === row[2].round) usual = foot - y;
        expect(foot - y, `round ${round}'s label, down from its track`).toBeLessThan(usual + 8);
      }
      // From the middle of the map to the wordmark and to a link, a frame at a time
      const mid = tracks[Math.floor(tracks.length / 2)];
      for (const name of ["PitWall home", "Standings", "Academy"]) {
        const b = await page.locator("header").getByRole("link", { name }).boundingBox();
        if (!b) throw new Error(`no ${name} in the top bar`);
        await page.mouse.move(mid.x, mid.y);
        await wait(page, 800);
        for (let i = 1; i <= 10; i++) {
          const part = i / 10;
          await page.mouse.move(mid.x + (b.x + b.width / 2 - mid.x) * part, mid.y + (b.y + b.height / 2 - mid.y) * part);
          await page.clock.runFor(48);
          await check(`${i} of 10 steps to ${name}`);
        }
        await wait(page, 600);
        await check(`the mouse on ${name}`);
      }
      expect(covered).toEqual([]);
    });
  }

  test("a lens shrinking to a smaller window's size stays off the top bar's words too", async ({ page }) => {
    if (page.viewportSize()?.width !== 1440) return;
    await openPaused(page, OFF_SEASON);
    await resize(page, { width: 1910, height: 950 });
    await track(page, 1).focus();
    await wait(page, 2500);
    const big = (await lens(page)).r;
    await resize(page, { width: 1280, height: 640 });
    const covered: string[] = [];
    for (let i = 1; i <= 25; i++) {
      await page.clock.runFor(32);
      const what = await overTheBar(page);
      if (what) covered.push(`${i * 2} frames on: ${what}`);
    }
    expect(covered).toEqual([]);
    expect((await lens(page)).r).toBeLessThan(big - 40);
  });

  test("a click between two of the top row's tracks asks about the one the lens names, however high up the mouse is", async ({
    page,
  }) => {
    if (phone(page)) return;
    await openPaused(page, OFF_SEASON, { run: true });
    await wait(page, 2500);
    const tracks = await spots(page);
    const row = tracks.filter((t) => Math.abs(t.y - tracks[0].y) < 40);
    // The two neighbours furthest apart in height, where the mouse's own height would tell most
    const pairs = row.slice(1).map((t, i) => [row[i], t]);
    const [a, b] = pairs.sort((p, q) => Math.abs(q[0].y - q[1].y) - Math.abs(p[0].y - p[1].y))[0];
    const top = Math.min(...row.map((t) => t.y));
    for (const off of [-5, -2, 2, 5]) {
      const [x, y] = [(a.x + b.x) / 2 + off, top - 45];
      await page.mouse.move(x, y);
      await wait(page, 1000);
      const { named, shown } = await lens(page);
      expect(shown).toBe(true);
      await page.mouse.click(x, y);
      await wait(page, 1000);
      expect((await lens(page)).named, `${off}px from the middle`).toBe(named);
      await hide(page).click();
    }
  });

  test("over the top bar's links the lens stays where it was; between them and the wordmark it goes with the mouse along the top row", async ({
    page,
  }) => {
    if (phone(page)) return;
    await openPaused(page, OFF_SEASON);
    await wait(page, 2500);
    const place = async (name: string) => {
      const b = await page.locator("header").getByRole("link", { name }).boundingBox();
      if (!b) throw new Error(`no ${name} in the top bar`);
      return b;
    };
    const [logo, first, last] = [await place("PitWall home"), await place("Standings"), await place("Academy")];
    // Up from the track under the first link
    const tracks = await spots(page);
    const under = tracks.filter((t) => Math.abs(t.y - tracks[0].y) < 40).sort((a, b) => Math.abs(a.x - first.x) - Math.abs(b.x - first.x))[0];
    await page.mouse.move(under.x, under.y);
    await wait(page, 1200);
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
    await wait(page, 1000);
    const before = await lens(page);
    expect(before).toMatchObject({ named: under.round, shown: true });
    await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 5 });
    await wait(page, 1000);
    const after = await lens(page);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
    // No words in the middle of the bar: it goes along under the mouse, over the tracks, so it's never far behind
    const middle = { x: (logo.x + logo.width + first.x) / 2, y: 6 };
    await page.mouse.move(middle.x, middle.y);
    await wait(page, 1200);
    const l = await lens(page);
    expect(Math.abs(l.x - middle.x)).toBeLessThan(1);
    expect(l.shown).toBe(true);
    expect(l.y).toBeGreaterThan(Math.min(...tracks.map((t) => t.y)) - 1);
  });

  test("the lens goes with the mouse past the tracks, over the words, and names nothing there", async ({ page }) => {
    if (phone(page)) return;
    await openPaused(page, OFF_SEASON);
    await wait(page, 2500);
    const h1 = await page.getByRole("heading", { level: 1 }).boundingBox();
    const tracks = await spots(page);
    if (!h1) throw new Error("no headline");
    const foot = Math.max(...tracks.map((t) => t.y));
    const past = [
      { where: "over the headline", x: h1.x + h1.width / 2, y: h1.y + h1.height - 30 },
      { where: "between the headline and the ask box", x: h1.x + h1.width + 20, y: h1.y + h1.height / 2 },
    ];
    for (const { where, x, y } of past) {
      // From a track straight there: no edge on the way where the lens stops
      const { x: fromX, y: fromY } = await spot(page, 2);
      await page.mouse.move(fromX, fromY);
      await wait(page, 1500);
      expect((await lens(page)).shown, `${where}: on a track first`).toBe(true);
      await page.mouse.move(x, y);
      await wait(page, 1500);
      const l = await lens(page);
      expect(Math.hypot(l.x - x, l.y - y), where).toBeLessThan(1);
      expect(l.shown, `${where}: no race in it`).toBe(false);
    }
    expect(foot).toBeLessThan(h1.y);
  });

  test("a clicked track keeps the lens wherever the mouse goes, until its answer is put away", async ({ page }) => {
    if (phone(page)) return;
    // Race week, when a lens let go would be back on the race after 3.5 seconds
    await openPaused(page, RACE_WEEK);
    await wait(page, 2500);
    const { x, y } = await spot(page, 3);
    // Off its middle: the lens goes to the track, not to the mouse
    await page.mouse.click(x + 20, y + 12);
    await wait(page, 1500);
    await expect(rim(page)).toHaveAttribute("data-held");
    const b = await ask(page).boundingBox();
    const other = await spot(page, 12);
    if (!b) throw new Error("no ask box");
    for (const to of [other, { x: b.x + 60, y: b.y + b.height - 40 }, other]) {
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await wait(page, 5000);
      const held = await lens(page);
      expect(held).toMatchObject({ named: 3, shown: true });
      expect(held.apart).toBeLessThan(1);
    }
    await hide(page).click();
    await wait(page, 3300);
    expect((await lens(page)).named).toBe(3);
    // The mouse is still in the box, so nothing on the map frees the lens: it goes home on its own
    await wait(page, 2500);
    expect((await lens(page)).named).toBe(23);
    await page.mouse.move(other.x, other.y);
    await wait(page, 1500);
    expect((await lens(page)).named).toBe(12);
    await expect(rim(page)).not.toHaveAttribute("data-held");
  });

  test("a click past the tracks lets a clicked track go and asks nothing", async ({ page }) => {
    if (phone(page)) return;
    await openPaused(page, OFF_SEASON);
    await wait(page, 2500);
    const { x, y } = await spot(page, 3);
    await page.mouse.click(x, y);
    await wait(page, 1500);
    await expect(box(page)).toHaveValue("How did Antonelli win the Japanese Grand Prix from pole?");
    // Between the words and the ask box, under the last row
    const b = await ask(page).boundingBox();
    if (!b) throw new Error("no ask box");
    await page.mouse.click(b.x - 24, b.y + b.height - 30);
    await wait(page, 1500);
    const l = await lens(page);
    // To a pixel each way: a click's own place is rounded
    expect(Math.hypot(l.x - b.x + 24, l.y - b.y - b.height + 30)).toBeLessThan(2);
    expect(l.shown).toBe(false);
    await expect(box(page)).toHaveValue("How did Antonelli win the Japanese Grand Prix from pole?");
  });

  test("race week: the keyboard holds the lens on its track, and leaving the map sends it back to the race", async ({
    page,
  }) => {
    if (phone(page)) return;
    await openPaused(page, RACE_WEEK);
    await track(page, 5).focus();
    await wait(page, 6000);
    expect((await lens(page)).named).toBe(5);
    await box(page).focus();
    await wait(page, 3300);
    expect((await lens(page)).named).toBe(5);
    await wait(page, 1500);
    expect((await lens(page)).named).toBe(23);
  });

  test("Enter on a track keeps the lens on it, wherever the mouse goes, until its answer is put away", async ({ page }) => {
    if (phone(page)) return;
    // Race week, when a lens let go would be back on the race after 3.5 seconds
    await openPaused(page, RACE_WEEK);
    await track(page, 5).focus();
    await wait(page, 2500);
    await page.keyboard.press("Enter");
    await expect(box(page)).toBeFocused();
    const { x, y } = await spot(page, 2);
    await page.mouse.move(x, y);
    await wait(page, 5000);
    const held = await lens(page);
    expect(held.named).toBe(5);
    expect(held.apart).toBeLessThan(1);
    await page.keyboard.press("Escape");
    await page.mouse.move(x + 1, y);
    await wait(page, 1500);
    expect((await lens(page)).named).toBe(2);
  });

  test("with no mouse at all, putting an answer away sends the lens home", async ({ page }) => {
    if (phone(page)) return;
    await openPaused(page, RACE_WEEK);
    await track(page, 5).focus();
    await wait(page, 2500);
    await page.keyboard.press("Enter");
    await wait(page, 6000);
    expect((await lens(page)).named).toBe(5);
    await page.keyboard.press("Escape");
    await wait(page, 3300);
    expect((await lens(page)).named).toBe(5);
    await wait(page, 2500);
    expect((await lens(page)).named).toBe(23);
  });

  test("a resize keeps the lens on its track and doesn't draw the map again", async ({ page }) => {
    await open(page, OFF_SEASON);
    // A phone's lens is where the scroll puts it: the top of the page is its first track at any width
    const round = phone(page) ? 1 : 6;
    if (!phone(page)) await track(page, round).focus();
    await expectLensOn(page, round);
    await outlines(page).evaluateAll((paths) => {
      for (const p of paths) {
        p.setAttribute("data-seen", "");
        for (const a of p.getAnimations()) a.finish();
      }
    });
    const size = page.viewportSize() ?? { width: 1440, height: 900 };
    await resize(page, { width: size.width + (phone(page) ? 40 : 160), height: size.height });
    // The same 23 lines, each still whole
    const lines = await outlines(page).evaluateAll((paths) =>
      paths.map((p) => p.hasAttribute("data-seen") && parseFloat(getComputedStyle(p).strokeDashoffset) === 0),
    );
    expect(lines).toEqual(Array(23).fill(true));
    await expectLensOn(page, round);
  });
});

// ── A click, a tap and the keyboard on the map ──

test("a click on a track opens the engineer's saved answer at once, without the chat, and leaves the reader on the map", async ({
  page,
}) => {
  const seen = watch(page);
  await open(page, OFF_SEASON);
  await clickTrack(page, 1);
  await expect(box(page)).toHaveValue("How did Russell win the Australian Grand Prix from pole?");
  await expect(thread(page)).toHaveText(SAVED["How did Russell win the Australian Grand Prix from pole?"]);
  await expect(box(page)).not.toBeFocused();
  // Another track's takes its place
  await clickTrack(page, 2);
  await expect(thread(page)).toHaveText(SAVED["How did Antonelli win the Chinese Grand Prix from pole?"]);
  // A race still to run has none: its question waits in the box
  await clickTrack(page, 22);
  await expect(box(page)).toHaveValue("What should I know before the Qatar Grand Prix?");
  await expectClosed(page);
  expect(seen.chat).toEqual([]);
});

test("a saved answer comes in as a live one does, and a typed question after it carries it along", async ({ page }) => {
  let sent: { message: string; history: { role: string; content: string }[] } | undefined;
  await page.route("**/api/v1/chat", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'data: {"type":"token","data":"Russell."}\n\ndata: {"type":"done"}\n\n',
    });
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openPaused(page, OFF_SEASON);
  await wait(page, 3000);
  const question = "How did Antonelli win the Canadian Grand Prix from second?";
  await clickTrack(page, 5);
  await expect(thread(page)).toContainText("Transmitting");
  await page.clock.runFor(600);
  const some = (await thread(page).textContent()) ?? "";
  expect(some.length).toBeGreaterThan(5);
  expect(some.length).toBeLessThan(SAVED[question].length);
  expect(SAVED[question].startsWith(some.trim())).toBe(true);
  await wait(page, 4000, 3000);
  await expect(thread(page)).toHaveText(SAVED[question]);
  // The same question asked again is still the saved one's
  await send(page).click();
  await wait(page, 4000, 3000);
  await expect(thread(page)).toHaveText(SAVED[question]);
  expect(sent).toBeUndefined();
  await box(page).fill("Who was on pole?");
  await send(page).click();
  await expect(thread(page)).toHaveText("Russell.");
  expect(sent?.message).toBe("Who was on pole?");
  expect(sent?.history).toEqual([
    { role: "user", content: question },
    { role: "assistant", content: SAVED[question] },
  ]);
});

test("a click between two tracks asks about the nearer one", async ({ page }) => {
  await open(page, OFF_SEASON);
  const a = await bring(page, 2);
  const b = await spot(page, 3);
  const between = (part: number) => [a.x + (b.x - a.x) * part, a.y + (b.y - a.y) * part] as const;
  await page.mouse.click(...between(0.45));
  await expect(box(page)).toHaveValue("How did Antonelli win the Chinese Grand Prix from pole?");
  await page.mouse.click(...between(0.55));
  await expect(box(page)).toHaveValue("How did Antonelli win the Japanese Grand Prix from pole?");
});

test("the lens says where a winner started, and so does the click's question", async ({ page }) => {
  await open(page, OFF_SEASON);
  await clickTrack(page, 13);
  await expectLensOn(page, 13);
  await expect(named(page).locator("em")).toHaveText("Antonelli, from 19th");
  await expect(box(page)).toHaveValue("How did Antonelli win the Italian Grand Prix from 19th?");
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a tap on a track opens its saved answer, with the lens on it", async ({ page }) => {
    const seen = watch(page);
    await open(page, OFF_SEASON);
    const { x, y } = await bring(page, 5);
    await page.touchscreen.tap(x, y);
    await expect(box(page)).toHaveValue("How did Antonelli win the Canadian Grand Prix from second?");
    // No keyboard over the map: the field waits for its own tap
    await expect(box(page)).not.toBeFocused();
    await expectLensOn(page, 5);
    // The one under it: the lens goes there too, so the race it shows is the race in the box
    // (on a small phone the open answer lies over it, so it's put away first)
    if (phone(page)) await hide(page).click();
    const below = await spot(page, phone(page) ? 6 : 13);
    await page.touchscreen.tap(below.x, below.y);
    await expect(box(page)).toHaveValue(
      phone(page)
        ? "How did Antonelli win the Monaco Grand Prix from pole?"
        : "How did Antonelli win the Italian Grand Prix from 19th?",
    );
    await expectLensOn(page, below.round);
    if (phone(page)) {
      // And clear of the ask box, near where the scroll keeps it
      const l = await lens(page);
      expect(Math.abs(l.y / (page.viewportSize()?.height ?? 1) - 0.42)).toBeLessThan(0.05);
    }
    expect(seen.chat).toEqual([]);
  });

  test("the page still zooms with two fingers over the map", async ({ page }) => {
    await open(page, OFF_SEASON);
    await expect(page.locator("[data-map-field]")).toHaveCSS("touch-action", "manipulation");
  });
});

test("Enter on a track in the keyboard's list opens its answer; a race with none waits in the field for another Enter", async ({
  page,
}) => {
  const asked = await chatSays(page, "It's the race before the last.");
  await open(page, OFF_SEASON);
  await track(page, 5).focus();
  await expectLensOn(page, 5);
  await page.keyboard.press("Enter");
  await expect(thread(page)).toHaveText(SAVED["How did Antonelli win the Canadian Grand Prix from second?"]);
  await expect(box(page)).toBeFocused();
  await track(page, 22).focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("What should I know before the Qatar Grand Prix?");
  await expect(box(page)).toBeFocused();
  expect(asked).toEqual([]);
  await page.keyboard.press("Enter");
  await expect(thread(page)).toContainText("It's the race before the last.");
  expect(asked).toEqual(["What should I know before the Qatar Grand Prix?"]);
});

test("Tab goes from track to track, out to the ask box after the last and back to the top bar before the first", async ({
  page,
}) => {
  await open(page, OFF_SEASON);
  await track(page, 5).focus();
  await page.keyboard.press("Tab");
  await expect(track(page, 6)).toBeFocused();
  await track(page, 1).focus();
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.closest("header") != null)).toBe(true);
  await track(page, 23).focus();
  await page.keyboard.press("Tab");
  await expect(box(page)).toBeFocused();
});

test("the lens's ring is thicker while the keyboard is on a track, and thin again once it leaves", async ({ page }) => {
  await open(page, OFF_SEASON);
  await expect(rim(page)).toHaveCSS("border-top-color", INK);
  await expect(rim(page)).not.toHaveCSS("border-top-width", "3px");
  await track(page, 22).focus();
  await page.keyboard.press("Tab");
  await expect(track(page, 23)).toBeFocused();
  await expect(rim(page)).toHaveCSS("border-top-width", "3px");
  await expectLensOn(page, 23);
  await page.keyboard.press("Tab");
  await expect(rim(page)).not.toHaveCSS("border-top-width", "3px");
});

test("the keyboard reaches every track, its label whole inside the lens, clear of the ask box and the headline", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await open(page, OFF_SEASON);
  const trouble: string[] = [];
  for (let round = 1; round <= 23; round++) {
    await track(page, round).focus();
    await expectLensOn(page, round);
    const wrong = await labelTrouble(page);
    if (wrong) trouble.push(`round ${round}: ${wrong}`);
  }
  expect(trouble).toEqual([]);
});

test("the label stays inside the lens in a small window, at the window's side, and with a countdown or a podium in it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const own = page.viewportSize() ?? { width: 1440, height: 900 };
  const sizes = own.width === 1440 ? [{ width: 1280, height: 640 }, { width: 1440, height: 760 }, own] : [own];
  const trouble: string[] = [];
  for (const state of STATES) {
    await page.setViewportSize(own);
    await open(page, state);
    for (const size of sizes) {
      if (size !== own || sizes.length > 1) await resize(page, size);
      const check = async (where: string) => {
        // A resize lays the label out before the lens's next frame puts it in its place
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const wrong = await labelTrouble(page);
        if (wrong) trouble.push(`${size.width}x${size.height} ${state[0]}, ${where}: ${wrong}`);
      };
      await check("at rest");
      if (phone(page)) continue;
      // The mouse down both sides of the window, as near them as it goes
      const outer = await spots(page);
      const [top, foot] = [Math.min(...outer.map((s) => s.y)), Math.max(...outer.map((s) => s.y))];
      for (const x of [1, size.width - 2]) {
        for (const part of [0, 0.25, 0.5]) {
          const y = top + (foot - top) * part;
          await page.mouse.move(x, y);
          await expect.poll(async () => {
            const l = await lens(page);
            return l.stopped && l.y > y ? 0 : Math.abs(l.y - y);
          }).toBeLessThan(1);
          await check(`the mouse at ${x}, ${Math.round(y)}`);
        }
      }
    }
  }
  expect(trouble).toEqual([]);
});

// ── The ask box ──

test("the ask box is 440px wide at the bottom right, and a phone's runs the screen's width along its foot", async ({
  page,
}) => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  for (const state of STATES) {
    await open(page, state);
    const b = await ask(page).boundingBox();
    if (!b) throw new Error("no ask box");
    expect(Math.abs(b.height - 131), `${state[0]}: ${b.height}px tall`).toBeLessThan(3);
    if (phone(page)) {
      expect([b.x, b.width]).toEqual([0, width]);
      expect(Math.abs(b.y + b.height - height)).toBeLessThan(1);
      continue;
    }
    expect(b.width).toBe(440);
    // The page's gutter: 3% of the window, 16 to 44px
    expect(width - b.x - b.width).toBeCloseTo(Math.min(44, Math.max(16, width * 0.03)), 0);
    const credit = await page.getByRole("contentinfo").boundingBox();
    expect(b.y + b.height).toBeLessThanOrEqual(credit?.y ?? 0);
  }
});

test("the engineer answers only when asked: Enter in an empty field asks what it offers, and Ask what's typed", async ({
  page,
}) => {
  const asked = await chatSays(page, "Antonelli won it by 40 points.");
  await open(page, OFF_SEASON);
  await page.waitForLoadState("networkidle");
  await expectClosed(page);
  expect(asked).toEqual([]);
  await box(page).press("Enter");
  await expectOpen(page);
  await expect(thread(page)).toHaveText("Antonelli won it by 40 points.");
  expect(asked).toEqual(["How did Antonelli win the 2026 title?"]);
  // The question it answers stands in the field
  await box(page).fill("Who came second?");
  await send(page).click();
  await expect.poll(() => asked).toEqual(["How did Antonelli win the 2026 title?", "Who came second?"]);
  await expect(box(page)).toHaveValue("Who came second?");
});

test("while an answer comes the box says so, and Ask stays red and the same width but sends nothing more", async ({
  page,
}) => {
  const answer = gate();
  const asked = await chatSays(page, "The race came down to the last stint.", answer.held);
  await open(page, OFF_SEASON);
  const face = send(page).locator("> span");
  const before = await send(page).boundingBox();
  await send(page).click();
  await expect(thread(page)).toHaveText("Transmitting…");
  await expect(send(page)).toHaveAttribute("aria-disabled", "true");
  await expect(send(page)).toHaveAccessibleName("Ask");
  await expect(face).toHaveCSS("background-color", RED);
  expect((await send(page).boundingBox())?.width).toBe(before?.width);
  await box(page).fill("And who came second?");
  await box(page).press("Enter");
  answer.release();
  await expect(thread(page)).toHaveText("The race came down to the last stint.");
  await expect(send(page)).toHaveAttribute("aria-disabled", "false");
  // The next question waited in the field
  await expect(box(page)).toHaveValue("And who came second?");
  expect(asked).toHaveLength(1);
});

test("after a failed ask the question waits in the field with Retry, and an emptied field stays empty", async ({
  page,
}) => {
  await page.route("**/api/v1/chat", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
  await open(page, OFF_SEASON);
  await box(page).fill("Who won in Monaco?");
  await send(page).click();
  await expect(send(page)).toHaveText("Retry");
  await expect(box(page)).toHaveValue("Who won in Monaco?");
  // The failure says so once, in its alert
  await expect(thread(page).getByRole("alert")).toContainText("Can't reach PitWall's race engineer");
  await expect(thread(page)).not.toContainText("No answer came back");
  await box(page).fill("");
  await expect(box(page)).toHaveValue("");
  await expect(send(page)).toHaveText("Ask");
});

test("a reload while the engineer answers keeps the question and says no answer came back", async ({ page }) => {
  await page.route("**/api/v1/chat", () => new Promise(() => {}));
  await open(page, OFF_SEASON);
  await box(page).fill("Who won in Monaco?");
  await send(page).click();
  await expect(thread(page)).toContainText("Transmitting");
  await page.reload();
  await expect(label(page)).toHaveCSS("opacity", "1");
  await expectOpen(page);
  await expect(thread(page)).toHaveText("No answer came back. Try asking again.");
  await expect(box(page)).toHaveValue("Who won in Monaco?");
});

test("a long answer opens over the field, 340px at most, and scrolls inside the box, by the keyboard too", async ({
  page,
}) => {
  await chatSays(page, LONG_ANSWER);
  await open(page, OFF_SEASON);
  const before = await ask(page).boundingBox();
  await box(page).press("Enter");
  await expect(thread(page)).toContainText("the last stint");
  const height = page.viewportSize()?.height ?? 0;
  const tallest = phone(page) ? Math.max(120, height * 0.58 - 268) : 340;
  await expect.poll(() => thread(page).evaluate((el) => el.clientHeight)).toBeGreaterThan(100);
  const { shown, whole } = await thread(page).evaluate((el) => ({ shown: el.clientHeight, whole: el.scrollHeight }));
  expect(shown).toBeLessThanOrEqual(Math.ceil(tallest));
  expect(whole).toBeGreaterThan(shown);
  // The box grows up, its foot where it was
  const after = await ask(page).boundingBox();
  expect((after?.y ?? 0) + (after?.height ?? 0)).toBeCloseTo((before?.y ?? 0) + (before?.height ?? 0), 0);
  expect(after?.y ?? 0).toBeLessThan(before?.y ?? 0);
  // Its foot fades while there's more under it
  await expect(thread(page)).toHaveAttribute("data-more", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(thread(page)).toBeFocused();
  // Its ring is inside it, white on the dark
  await expect(thread(page)).toHaveCSS("outline-style", "solid");
  await expect(thread(page)).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  await expect(thread(page)).toHaveCSS("outline-offset", "-2px");
  await page.keyboard.press("End");
  await expect(thread(page)).toHaveAttribute("data-more", "false");
});

test("the X or Escape puts an answer away, and focus held in the answer goes to the box, not the page's top", async ({
  page,
}) => {
  await chatSays(page, LONG_ANSWER);
  await open(page, OFF_SEASON);
  await box(page).press("Enter");
  await expectOpen(page);
  await hide(page).click();
  await expectClosed(page);
  await expect(ask(page)).toBeFocused();
  // Escape from the answer itself
  await box(page).press("Enter");
  await expect(thread(page)).toContainText("the last stint");
  await thread(page).focus();
  await page.keyboard.press("Escape");
  await expectClosed(page);
  await expect(ask(page)).toBeFocused();
  // And from the field, which keeps the focus
  await box(page).press("Enter");
  await expectOpen(page);
  await page.keyboard.press("Escape");
  await expectClosed(page);
  await expect(box(page)).toBeFocused();
});

test("a click on a track puts its own answer in the place of an open one", async ({ page }) => {
  const asked = await chatSays(page, LONG_ANSWER);
  await open(page, OFF_SEASON);
  await box(page).press("Enter");
  await expect(thread(page)).toContainText("the last stint");
  await clickTrack(page, 8);
  await expect(box(page)).toHaveValue("How did Russell win the Austrian Grand Prix from pole?");
  await expect(thread(page)).toHaveText(SAVED["How did Russell win the Austrian Grand Prix from pole?"]);
  expect(asked).toHaveLength(1);
});

test("a first click in the field picks all of a question the page put there, and never what the reader typed", async ({
  page,
}) => {
  await open(page, OFF_SEASON);
  const picked = () =>
    box(page).evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0));
  await clickTrack(page, 8);
  await box(page).click();
  expect(await picked()).toBe("How did Russell win the Austrian Grand Prix from pole?");
  // A second click puts the caret in it, as in any field
  await box(page).click();
  expect(await picked()).toBe("");
  await box(page).fill("Who won in Monaco?");
  await box(page).blur();
  await box(page).click();
  await expect(box(page)).toBeFocused();
  expect(await picked()).toBe("");
});

test("opening an answer moves no track and not the lens, at any size", async ({ page }) => {
  await chatSays(page, LONG_ANSWER);
  await open(page, OFF_SEASON);
  const own = page.viewportSize() ?? { width: 1440, height: 900 };
  const sizes = own.width === 1440 ? [{ width: 1280, height: 720 }, { width: 1910, height: 950 }, own] : [own];
  // Each track's place on the page, not the window
  const places = () =>
    outlines(page).evaluateAll((paths) =>
      paths.map((p) => {
        const b = p.getBoundingClientRect();
        return [b.x + scrollX, b.y + scrollY, b.width, b.height].map(Math.round);
      }),
    );
  for (const size of sizes) {
    await resize(page, size);
    // On a laptop the last track, the nearest to the box
    const round = phone(page) ? 9 : 23;
    await clickTrack(page, round);
    await expectLensOn(page, round);
    const before = await places();
    await box(page).fill("Tell me everything about it");
    await box(page).press("Enter");
    await expect(thread(page)).toContainText("the last stint");
    await expect.poll(() => thread(page).evaluate((el) => el.clientHeight)).toBeGreaterThan(100);
    expect(await places(), `${size.width}x${size.height}`).toEqual(before);
    await expectLensOn(page, round);
    // Nor does scrolling the answer
    await thread(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(thread(page)).toHaveAttribute("data-more", "false");
    await expectLensOn(page, round);
    await hide(page).click();
    await expectClosed(page);
  }
});

/** The phones a long answer is checked on, by the width of the project running. */
const PHONES: Record<number, number[]> = { 390: [844], 360: [740, 640] };

test("on a phone a long answer leaves the lens's label in view above the box, down the season", async ({ page }) => {
  if (!phone(page)) return;
  await chatSays(page, LONG_ANSWER);
  const width = page.viewportSize()?.width ?? 390;
  const trouble: string[] = [];
  for (const height of PHONES[width] ?? []) {
    await page.setViewportSize({ width, height });
    await open(page, OFF_SEASON);
    await clickTrack(page, 13);
    await expectLensOn(page, 13);
    await box(page).fill("Tell me everything about it");
    await box(page).press("Enter");
    await expect(thread(page)).toContainText("the last stint");
    await expect.poll(() => thread(page).evaluate((el) => el.clientHeight)).toBeGreaterThan(100);
    const wrong = await labelTrouble(page);
    if (wrong) trouble.push(`${width}x${height}: ${wrong}`);
    await page.evaluate(() => sessionStorage.clear());
  }
  expect(trouble).toEqual([]);
});

// ── The page round the map ──

test("the top bar has four links on a laptop, and a phone's Menu has all six pages, over the page", async ({ page }) => {
  await open(page, OFF_SEASON);
  const links = (name: string) =>
    page
      .getByRole("navigation", { name, exact: true })
      .getByRole("link")
      .evaluateAll((all) => all.map((a) => `${a.textContent} ${a.getAttribute("href")}`));
  const menu = page.getByRole("button", { name: "Open menu" });
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("link", { name: "PitWall home" })).toHaveAttribute("href", "/");
  if (!phone(page)) {
    await expect(menu).toBeHidden();
    expect(await links("Main")).toEqual(["Standings /standings", "Races /races", "Drivers /drivers", "Academy /academy"]);
    return;
  }
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  const before = await page.getByRole("heading", { level: 1 }).boundingBox();
  await menu.click();
  expect(await links("Menu")).toEqual([
    "Standings /standings",
    "Races /races",
    "Drivers /drivers",
    "Predictions /predictions",
    "Live /live",
    "Academy /academy",
  ]);
  expect(await page.getByRole("heading", { level: 1 }).boundingBox()).toEqual(before);
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Standings" }).click();
  await expect(page).toHaveURL(/\/standings$/);
});

test("the homepage is light with a dark ask box, and other pages stay dark", async ({ page }) => {
  await open(page, OFF_SEASON);
  await expect(page.locator("body")).toHaveCSS("background-color", CHALK);
  await expect(page.getByRole("banner").getByRole("link", { name: "PitWall home" })).toHaveCSS("color", INK);
  await expect(ask(page)).toHaveCSS("background-color", INK);
  await page.goto("/standings");
  await expect(page.getByRole("banner")).toHaveCSS("background-color", "rgb(10, 11, 15)");
});

test("a phone's browser bar takes the light page's colour on the homepage, and the dark one elsewhere", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#E6E8E8");
  await page.goto("/standings");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0A0B0F");
});
