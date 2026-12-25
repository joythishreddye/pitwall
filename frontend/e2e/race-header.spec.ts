import { expect, test, type Page } from "@playwright/test";

// The race page's own look at every width: which race it is, over the flag; no text too small to read; every control big
// enough for a finger; nothing past the screen; and the light top bar and credit the homepage has. The three projects
// run 1440, 768 and 390; 360 is added for the narrowest phones. Monza 2026 (race 186) from the saved fixture.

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

async function monza(page: Page) {
  await page.goto("/races/186");
  await expect(page.locator("[role=row][data-code]")).toHaveCount(22);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

test("the race, its track and its day stand over the flag, with the way to the full result", async ({ page }) => {
  await monza(page);
  await expect(page.locator("#race-name")).toHaveText("Italian Grand Prix");
  await expect(page.getByText("Monza · 6 September 2026")).toBeVisible();
  await page.getByRole("link", { name: "Full result" }).click();
  await expect(page.getByRole("heading", { name: "Full result" })).toBeInViewport();
  await page.getByRole("link", { name: "Back to the race" }).click();
  await expect(page.locator("#flag")).toBeInViewport();
});

test("the page has the light top bar, with no page of its own marked, and the data's licences", async ({ page }) => {
  await monza(page);
  await expect(page.getByRole("link", { name: "PitWall home" })).not.toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(230, 232, 232)");
  const credit = page.getByRole("contentinfo");
  for (const words of ["OpenF1 and Jolpica F1 (CC BY-NC-SA 4.0)", "f1-circuits-svg (CC BY 4.0)"]) {
    await expect(credit).toContainText(words);
  }
});

async function readable(page: Page) {
  await monza(page);
  const floor = (page.viewportSize()?.width ?? 0) < 768 ? 12 : 13;
  const small = await page.locator("body").evaluate((body, min) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const el = node.parentElement;
      if (!text || !el || !el.checkVisibility()) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < min) out.push(`"${text}" at ${size}px`);
    }
    return out;
  }, floor);
  expect(small).toEqual([]);
  // The names in the result are as tall as their rows; everything else pressed is 44 by 44 px (the credit's link is
  // words in a sentence)
  const tight = await page.locator("main").evaluate((main) =>
    [...main.querySelectorAll<HTMLElement>("a, button")]
      .filter((el) => !el.closest("[role=table]"))
      .flatMap((el) => {
        const box = el.getBoundingClientRect();
        return box.width === 0 || (box.width >= 44 && box.height >= 44) ? [] : [`${el.textContent}: ${box.width}x${box.height}`];
      }),
  );
  expect(tight).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("every word can be read, every control pressed, and nothing runs past the screen", async ({ page }) => {
  await readable(page);
});

test.describe("on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test("every word can be read, every control pressed, and nothing runs past the screen", async ({ page }) => {
    await readable(page);
  });
});
