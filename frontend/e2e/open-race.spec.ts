import { expect, test, type Page } from "@playwright/test";

// A race opened from the Races page: its name and its track are there at once, from the list already loaded, and the
// track glides in from where it was pressed. Reduced motion, or a race opened from its address, has no glide.

test.use({ reducedMotion: "no-preference" });

test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

interface Move {
  /** Where the outline's middle is drawn as the move starts */
  x: number;
  y: number;
  /** How far into the move it starts, in ms */
  at: number;
}
/** Keeps each move of an outline: where it starts on the screen, and how far in. */
const watchMoves = (page: Page) =>
  page.addInitScript(() => {
    const seen: Move[] = [];
    Object.assign(window, { moves: seen });
    const real = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const move = real.call(this, frames, options);
      if (this.matches("[data-track]")) {
        const box = this.getBoundingClientRect();
        const it = { x: box.x + box.width / 2, y: box.y + box.height / 2, at: 0 };
        seen.push(it);
        queueMicrotask(() => (it.at = Number(move.currentTime)));
      }
      return move;
    };
  });
const moves = (page: Page) => page.evaluate(() => (window as unknown as { moves: Move[] }).moves);
const bar = (page: Page) => page.getByRole("region", { name: "The race" });
const row = (page: Page) => page.locator('ol a[href="/races/186"]');

async function holdTheRace(page: Page) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/v1/races/186", async (route) => {
    await held;
    await route.continue();
  });
  return () => letGo();
}

test("a race picked from the list has its name before its data, and its track glides in from its row", async ({ page }) => {
  await watchMoves(page);
  const letGo = await holdTheRace(page);
  await page.goto("/races");
  await row(page).scrollIntoViewIfNeeded();
  const from = (await row(page).locator("[data-track]").boundingBox())!;
  await row(page).click();
  await expect(bar(page).getByText("Italian Grand Prix", { exact: true })).toBeVisible();
  const [first] = await moves(page);
  expect(Math.abs(first.x - (from.x + from.width / 2))).toBeLessThan(2);
  expect(Math.abs(first.y - (from.y + from.height / 2))).toBeLessThan(2);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  letGo();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Antonelli wins from 19th.");
  // Every move after the first carries it on: none starts over
  for (const later of (await moves(page)).slice(1)) expect(later.at).toBeGreaterThan(0);
  // It comes to rest where the page draws it
  await expect.poll(() => bar(page).locator("[data-track]").evaluate((el) => el.getAnimations().length)).toBe(0);
});

test("a race picked on the line glides from the words under it, where a tablet has no track to glide", async ({ page }) => {
  await watchMoves(page);
  await page.goto("/races");
  const onLine = page.locator('a[data-race][href="/races/186"]');
  await onLine.focus();
  const track = page.locator("[data-opens='186'] [data-track]");
  await expect(track).toBeAttached();
  // Between a phone and a laptop the words have no room for the track
  const from = await track.boundingBox();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Antonelli wins from 19th.");
  const [first] = await moves(page);
  if (!from) return expect(first).toBeUndefined();
  expect(Math.abs(first.x - (from.x + from.width / 2))).toBeLessThan(2);
  expect(Math.abs(first.y - (from.y + from.height / 2))).toBeLessThan(2);
});

test("a race whose data doesn't come keeps its name", async ({ page }) => {
  await page.route("**/api/v1/races/186", (route) => route.fulfill({ status: 503, json: { detail: "down" } }));
  await page.goto("/races");
  await row(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Couldn't load this race.");
  await expect(bar(page).getByText("Italian Grand Prix", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("the race page's track never covers the phone's menu", async ({ page }) => {
  await page.goto("/races/186");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Antonelli wins from 19th.");
  const layer = (el: Element) => Number(getComputedStyle(el).zIndex);
  expect(await bar(page).locator("[data-track]").evaluate(layer)).toBeLessThan(await page.getByRole("banner").evaluate(layer));
});

test("a race opened from its address, or with reduced motion, has no glide", async ({ page }) => {
  await watchMoves(page);
  await page.goto("/races/186");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Antonelli wins from 19th.");
  expect(await moves(page)).toEqual([]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/races");
  await row(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Antonelli wins from 19th.");
  expect(await moves(page)).toEqual([]);
});

test("a race opened from its address has each id once, with its loading screen sent beside it", async ({ request }) => {
  const sent = await (await request.get("/races/186")).text();
  const ids = [...sent.matchAll(/<[a-z][^<>]*?\sid="([^"]+)"/g)].map(([, id]) => id);
  expect(ids).toContain("flag");
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
});
