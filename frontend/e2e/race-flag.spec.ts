import { expect, test, type Locator, type Page } from "@playwright/test";

// The race page's flag: it opens on the race's story, worked out from its lap file, and a pointer, a finger or the arrow
// keys drive the car through the laps, with the lap in words under the headline. This suite runs with "reduce motion"
// on, so the flag is drawn at once; one block turns motion on for the opening. Monza 2026 (race 186), won from 19th.

let errors: string[] = [];
test.beforeEach(async ({ context, baseURL, page }) => {
  errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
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

const headline = (page: Page) => page.getByRole("heading", { level: 1 });
const flag = (page: Page) => page.locator("#flag");
/** The line under the headline */
const line = (page: Page) => headline(page).locator("xpath=following-sibling::p[1]");

async function monza(page: Page) {
  await page.goto("/races/186");
  await expect(headline(page)).toContainText("Antonelli wins from 19th.");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
}

test("the page opens on the race's story, drawn at once with reduced motion", async ({ page }) => {
  await monza(page);
  await expect(line(page)).toHaveText("Past Russell on lap 50, and 3.857 seconds clear at the flag.");
  await expect(flag(page)).toHaveRole("slider");
  await expect(flag(page)).toHaveAccessibleName("Antonelli's race, lap by lap");
  await expect(flag(page)).toHaveAttribute("aria-valuetext", "Lap 53 of 53. Antonelli was 1st.");
  await expect(flag(page)).not.toHaveClass(/entering|exploring/);
});

test("a race led on every lap opens on the gap to second", async ({ page }) => {
  await page.goto("/races/190");
  await expect(headline(page)).toContainText("Verstappen leads every lap.");
  await expect(line(page)).toHaveText("All 62 laps from pole, with Leclerc 7.335 seconds back at the flag.");
  await expect(flag(page)).toHaveAccessibleName("The time between Verstappen and Leclerc, lap by lap");
});

test("the arrow keys drive the car a lap at a time, and the lap is told in words", async ({ page }) => {
  await monza(page);
  await flag(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "52");
  await page.keyboard.press("PageDown");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "47");
  await page.keyboard.press("Home");
  await expect(flag(page)).toHaveAttribute("aria-valuetext", "Start. Antonelli was 19th.");
  await expect(line(page)).toHaveText("Antonelli started 19th. Gasly started first.");
  await page.keyboard.press("End");
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
});

test("the car goes where the pointer is", async ({ page }) => {
  await monza(page);
  const box = (await flag(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await expect(flag(page)).toHaveClass(/exploring/);
  // Half-way across the flag is half-way through the race
  const lap = Number(await flag(page).getAttribute("aria-valuenow"));
  expect(Math.abs(lap - 26.5)).toBeLessThanOrEqual(1);
  await expect(line(page)).toContainText("Antonelli");
  const car = (await flag(page).locator('[data-f="car"]').boundingBox())!;
  expect(Math.abs(car.x + car.width / 2 - (box.x + box.width / 2))).toBeLessThan(3);
});

/** A finger on the flag: down, a move and up, as the browser reports them. */
const swipe = (el: Locator, dx: number, dy: number) =>
  el.evaluate(
    (node, [x, y]) => {
      const b = node.getBoundingClientRect();
      const from = { x: b.left + b.width * 0.7, y: b.top + b.height / 2 };
      const send = (type: string, cx: number, cy: number) =>
        node.dispatchEvent(
          new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: cx, clientY: cy, bubbles: true }),
        );
      send("pointerdown", from.x, from.y);
      send("pointermove", from.x + x / 2, from.y + y / 2);
      send("pointermove", from.x + x, from.y + y);
      send("pointerup", from.x + x, from.y + y);
    },
    [dx, dy] as const,
  );

test("a finger drives the car sideways, and leaves it alone when it scrolls the page", async ({ page }) => {
  await monza(page);
  await swipe(flag(page), 2, 60);
  await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
  await swipe(flag(page), -80, 4);
  await expect(flag(page)).toHaveClass(/exploring/);
  expect(Number(await flag(page).getAttribute("aria-valuenow"))).toBeLessThan(53);
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the flag unrolls once, and rests at the finish", async ({ page }) => {
    await page.goto("/races/186");
    await expect(flag(page)).toHaveClass(/entering/);
    await expect(flag(page)).not.toHaveClass(/entering/, { timeout: 5_000 });
    await expect(flag(page)).toHaveAttribute("aria-valuenow", "53");
  });
});
