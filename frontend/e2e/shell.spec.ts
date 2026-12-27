import { expect, test, type Locator, type Page } from "@playwright/test";

// The site's shell: the top bar with the wordmark, 7 items and ASK THE ENGINEER, a phone bar
// with a Menu below 1100px, and the footer. Every page has it but the homepage, whose own light top bar and one-line
// credit are checked in the second half of this file; the shell's own checks run on the drivers page.
const SHELL = "header, footer";
// A page that wears the shell
const SHELL_PAGE = "/drivers";
// A fixed clock, so anything the page computes from today's date is the same on every run.
const NOW = new Date("2026-11-25T18:00:00Z");
// Where the full bar fits (site-header.tsx): below this the phone bar takes its place
const FULL_BAR = 1100;
// The width from which the homepage shows its four links (home-header.tsx); below it a Menu takes their place
const HOME_LINKS = 760;

// Nothing reaches the network beyond this machine, not even once: a request to any other host is aborted
// before it's sent, and the first test below then fails on it.
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

async function openPage(page: Page, path: string) {
  await page.clock.setFixedTime(NOW);
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const width = (page: Page) => page.viewportSize()?.width ?? 0;
const wide = (page: Page) => width(page) >= FULL_BAR;

// The focus ring: 2px solid white, or the page's ink on the light homepage's own shell
const RING = { width: "2px", style: "solid", colour: "rgb(255, 255, 255)" };
const INK_RING = { ...RING, colour: "rgb(21, 23, 27)" };
const ring = (el: Locator) =>
  el.evaluate((node) => {
    const style = getComputedStyle(node);
    return { width: style.outlineWidth, style: style.outlineStyle, colour: style.outlineColor };
  });
/** The brightest pixel in a shot (0 to 255, by its darkest channel), read back by the page. */
const brightest = (page: Page, png: Buffer) =>
  page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    let most = 0;
    for (let i = 0; i < data.length; i += 4) most = Math.max(most, Math.min(data[i], data[i + 1], data[i + 2]));
    return most;
  }, `data:image/png;base64,${png.toString("base64")}`);

/**
 * The bar's approved pictures were taken on the standings page, which is light now and has another bar. The mark on the
 * page's own name moves there from Drivers, and the pictures hold: nothing else in the bar depends on the page.
 */
const markStandings = (page: Page) =>
  page.getByRole("banner").evaluate((bar) => {
    for (const nav of bar.querySelectorAll("nav")) {
      const [drivers, standings] = ["/drivers", "/standings"].map((href) => nav.querySelector(`a[href="${href}"]`));
      if (!drivers || !standings) throw new Error("the bar has lost an item");
      [drivers.className, standings.className] = [standings.className, drivers.className];
    }
  });

/** Reach a control by the keyboard: a focus set by a script alone needn't show the ring. */
async function tabTo(page: Page, el: Locator) {
  await el.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(el).toBeFocused();
}

/** The controls a selector finds that are smaller than 44 by 44 px on screen. */
const smallControls = (page: Page, selector: string) =>
  page.evaluate(
    (found) =>
      [...document.querySelectorAll<HTMLElement>(found)].flatMap((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || (box.height >= 44 && box.width >= 44)) return [];
        return [`${box.width}x${box.height}px "${el.textContent?.trim() || el.getAttribute("aria-label")}"`];
      }),
    selector,
  );

/** The text on screen under a selector that's smaller than `floor` px. */
const smallText = (page: Page, selector: string, floor: number) =>
  page.evaluate(
    ([roots, min]) => {
      const out: string[] = [];
      for (const root of document.querySelectorAll(roots)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement;
          if (!el || !n.nodeValue?.trim() || el.getClientRects().length === 0) continue;
          const size = parseFloat(getComputedStyle(el).fontSize);
          if (size < min) out.push(`${size}px "${n.nodeValue.trim()}"`);
        }
      }
      return out;
    },
    [selector, floor] as const,
  );

test("no request leaves the machine, and none goes to the chat", async ({ page, baseURL }) => {
  const urls: string[] = [];
  page.on("request", (req) => urls.push(req.url()));
  await openPage(page, "/");
  const origin = new URL(baseURL ?? "http://127.0.0.1").hostname;
  const outside = urls.filter((u) => !u.startsWith("data:") && new URL(u).hostname !== origin);
  expect(outside, "requests that left 127.0.0.1").toEqual([]);
  expect(urls.filter((u) => u.includes("/api/v1/chat"))).toEqual([]);
});

test("the first Tab reaches SKIP TO CONTENT, seen only then, and it jumps past the top bar", async ({ page }) => {
  // White on the dark pages; ink on the light homepage, where white can't be seen
  for (const [path, seen] of [
    ["/", INK_RING],
    [SHELL_PAGE, RING],
  ] as const) {
    await openPage(page, path);
    const skip = page.getByRole("link", { name: "SKIP TO CONTENT" });
    // Out of sight until the keyboard reaches it
    expect((await skip.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expect.poll(async () => (await skip.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect.poll(() => ring(skip)).toEqual(seen);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`${path}#main$`));
    // The next stop is on the page, past the bar's
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => document.activeElement?.closest("main") != null),
      `${path}: focus is on the page`,
    ).toBe(true);
  }
});

test("Escape in the open menu takes focus back to the Menu button", async ({ page }) => {
  for (const [path, links] of [
    ["/", HOME_LINKS],
    [SHELL_PAGE, FULL_BAR],
  ] as const) {
    await openPage(page, path);
    const open = page.getByRole("button", { name: "Open menu" });
    if (width(page) >= links) {
      // Where the bar shows its links there's no Menu to open
      await expect(open).toBeHidden();
      continue;
    }
    await open.click();
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /^standings$/i }).focus();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "Menu" })).toHaveCount(0);
    await expect(open).toBeFocused();
  }
});

test.describe("the shell", () => {
  test("the full bar shows where it fits, the phone bar with a Menu below that", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    const main = page.getByRole("navigation", { name: "Main" });
    const menu = page.getByRole("button", { name: "Open menu" });
    if (wide(page)) {
      await expect(main).toBeVisible();
      await expect(menu).toBeHidden();
      await expect(main.getByRole("link")).toHaveText([
        "HOME",
        "STANDINGS",
        "RACES",
        "DRIVERS",
        "PREDICTIONS",
        "LIVE",
        "ACADEMY",
      ]);
      await expect(main.getByRole("link", { name: "DRIVERS" })).toHaveAttribute("aria-current", "page");
      // The full bar's items and ASK fit on one row, with nothing pushed past the 1440 column's gutter
      const ask = page.getByRole("banner").getByRole("link", { name: "ASK THE ENGINEER" });
      const box = await ask.boundingBox();
      expect(box?.y).toBeLessThan(20);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width(page) - 40 + 1);
    } else {
      await expect(main).toBeHidden();
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
    }
  });

  test("below the full bar, the Menu opens the 7 items, and Escape or a link closes it", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    if (wide(page)) {
      // Where the full bar shows every item there's no Menu to open
      await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
      return;
    }
    await page.getByRole("button", { name: "Open menu" }).click();
    const close = page.getByRole("button", { name: "Close menu" });
    await expect(close).toHaveAttribute("aria-expanded", "true");
    const items = page.getByRole("navigation", { name: "Menu" }).getByRole("link");
    await expect(items).toHaveCount(7);
    await expect(items.nth(3)).toHaveText("DRIVERS");
    await expect(items.nth(3)).toHaveAttribute("aria-current", "page");
    for (const box of await items.evaluateAll((links) => links.map((l) => l.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(44);
    }
    await markStandings(page);
    await expect(page.getByRole("banner")).toHaveScreenshot("menu-open.png");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "Menu" })).toHaveCount(0);

    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "RACES" }).click();
    await expect(page).toHaveURL(/\/races$/);
    await expect(page.getByRole("navigation", { name: "Menu" })).toHaveCount(0);
  });

  test("ASK THE ENGINEER is red on both bars and goes to the chat, without a reload", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    const ask = page.getByRole("banner").getByRole("link", { name: /ask the engineer/i }).filter({ visible: true });
    await expect(ask).toHaveAttribute("href", "/chat");
    // Its fill is on the slanted face inside it
    expect(
      await ask.evaluate((a) => getComputedStyle(a.querySelector("svg")?.parentElement ?? a).backgroundColor),
    ).toBe("rgb(217, 0, 27)");
    // A mark on the window survives a client-side page change only
    await page.evaluate(() => Object.assign(window, { pitwallSameDocument: true }));
    await ask.click();
    await expect(page).toHaveURL(/\/chat$/);
    expect(await page.evaluate(() => "pitwallSameDocument" in window), "the page reloaded").toBe(true);
  });

  // Every page keeps the shell's nav till its own redesign: 44px boxes 28px apart, 40px after the wordmark, the active
  // one underlined across its whole box
  test("the full bar's items keep their 44px boxes 28px apart, the active one underlined across it", async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await page.goto("/academy");
    if (!wide(page)) return;
    const nav = page.getByRole("navigation", { name: "Main" });
    // Polled: under reduced motion every property takes a 0.01ms transition (globals.css)
    await expect
      .poll(() =>
        nav.evaluate((el) => {
          const links = [...el.querySelectorAll("a")];
          const boxes = links.map((a) => a.getBoundingClientRect());
          const mark = document.querySelector('header a[aria-label="PitWall home"]')?.getBoundingClientRect();
          const active = links.find((a) => a.getAttribute("aria-current") === "page");
          const line = active ? getComputedStyle(active) : null;
          return {
            gap: getComputedStyle(el).columnGap,
            fromWordmark: Math.round(boxes[0].left - (mark?.right ?? 0)),
            gaps: boxes.slice(1).map((b, i) => Math.round(b.left - boxes[i].right)),
            boxes: links.map((a) => `${getComputedStyle(a).minWidth} ${getComputedStyle(a).paddingLeft}`),
            // The underline is the link's own border, its words straight inside it
            underline: line && `${active?.textContent} ${line.borderBottomWidth} ${line.borderBottomStyle} ${line.borderBottomColor}`,
            inside: active?.childElementCount,
          };
        }),
      )
      .toEqual({
        gap: "28px",
        fromWordmark: 40,
        gaps: [28, 28, 28, 28, 28, 28],
        boxes: Array(7).fill("44px 0px"),
        underline: "ACADEMY 3px solid rgb(217, 0, 27)",
        inside: 0,
      });
  });

  // A page that fills the window under the top bar (the chat) sizes itself by --pw-header-h (globals.css)
  test("the top bar is as tall as --pw-header-h says", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    const { bar, said } = await page.evaluate(() => ({
      bar: document.querySelector("header")?.getBoundingClientRect().height ?? 0,
      said: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--pw-header-h")),
    }));
    expect(bar).toBe(said);
  });

  test("every control in the shell is at least 44 by 44 px", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    expect(await smallControls(page, ":is(header, footer) :is(a, button)"), "shell controls under 44 by 44 px").toEqual([]);
  });

  // The full bar needs about 1080px with its gutters (site-header.tsx), so at 1100 its 7 items stay clear of ASK
  test("the full bar fits from 1100px, its items clear of ASK THE ENGINEER", async ({ page }) => {
    await page.setViewportSize({ width: FULL_BAR, height: 800 });
    await openPage(page, SHELL_PAGE);
    const { navRight, askLeft, askRight } = await page.evaluate(() => {
      const nav = document.querySelector('header nav[aria-label="Main"]')?.getBoundingClientRect();
      const ask = [...document.querySelectorAll("header a")]
        .find((a) => a.textContent?.includes("ASK THE ENGINEER"))
        ?.getBoundingClientRect();
      return { navRight: nav?.right ?? Infinity, askLeft: ask?.left ?? 0, askRight: ask?.right ?? Infinity };
    });
    expect(navRight).toBeLessThan(askLeft);
    expect(askRight).toBeLessThanOrEqual(FULL_BAR - 40);
  });

  // The page's gutters: 16px on a phone, 40px from 768px, as the page below the bar uses
  test("the top bar's wordmark lines up with the page's column", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    const left = await page
      .getByRole("link", { name: "PitWall home", exact: true })
      .filter({ visible: true })
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(left).toBe(width(page) >= 768 ? 40 : 16);
  });

  test("no text in the shell is under 13 px, or 12 px on a phone", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    const floor = width(page) < 768 ? 12 : 13;
    expect(await smallText(page, SHELL, floor), `shell text under ${floor} px`).toEqual([]);
  });

  test("the shell shows no LIVE label or pulsing live dot outside a session", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    const live = await page.evaluate((selector) => {
      const out: string[] = [];
      for (const root of document.querySelectorAll<HTMLElement>(selector)) {
        for (const el of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
          if (el.getClientRects().length === 0) continue;
          // Nothing in the shell animates outside a session, so any CSS animation counts (a pulse, a ping).
          // globals.css's reduced-motion rule shortens animations but keeps their names.
          for (const pseudo of [null, "::before", "::after"]) {
            const name = getComputedStyle(el, pseudo).animationName;
            if (name !== "none") out.push(`${name} on ${el.tagName.toLowerCase()}${pseudo ?? ""}`);
          }
          // The nav link to the Live page says "LIVE" as a page name, not as a live indicator.
          if (el.closest('a[href="/live"]')) continue;
          const own = [...el.childNodes]
            .filter((c) => c.nodeType === Node.TEXT_NODE)
            .map((c) => c.nodeValue ?? "")
            .join(" ");
          if (/\blive\b/i.test(own)) out.push(`text "${own.trim()}"`);
        }
      }
      return out;
    }, SHELL);
    expect(live, "live indicators in the shell").toEqual([]);
  });

  // Baselines of the top bar at each width. The page content isn't
  // in them, so the drivers page can change without touching these.
  test("the top bar matches its approved screenshots", async ({ page }) => {
    await openPage(page, SHELL_PAGE);
    await markStandings(page);
    await expect(page.getByRole("banner")).toHaveScreenshot("topbar.png");
  });
});

test.describe("the homepage's own top bar, ask box and credit", () => {
  test("every control is at least 44 by 44 px, but the credit's link, which is words in a sentence", async ({ page }) => {
    // A failed ask opens the answer's place in the box, with its X
    await page.route("**/api/v1/chat", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
    await openPage(page, "/");
    await page.locator("#ask button[type='submit']").click();
    await expect(page.getByRole("button", { name: "Hide the answer" })).toBeVisible();
    if (width(page) < HOME_LINKS) await page.getByRole("button", { name: "Open menu" }).click();
    // The keyboard's list isn't seen and the mouse never meets it: a click on the map goes to the nearest track
    const seen = ":is(header, main) :is(a, button, input):not([data-track-list] *)";
    expect(await smallControls(page, seen), "controls under 44 by 44 px").toEqual([]);
    // The 44px rule exempts a link inside a sentence, where a taller target would push its lines apart (WCAG 2.5.8,
    // Inline): the credit's is one, in the footer's own text. It goes to every source and its licence
    const credit = page.getByRole("contentinfo").getByRole("link");
    await expect(credit).toHaveText(["Jolpica F1"]);
    await expect(credit).toHaveAttribute("href", /\/DATA_LICENSE\.md$/);
    expect(
      await credit.evaluateAll((links) =>
        links.map((a) => getComputedStyle(a).display === "inline" && a.previousSibling?.nodeType === Node.TEXT_NODE),
      ),
    ).toEqual([true]);
  });

  test("no text on the homepage is under 13 px, a phone's too", async ({ page }) => {
    await openPage(page, "/");
    await expect(page.locator("[data-lens-label]")).toHaveCSS("opacity", "1");
    expect(await smallText(page, "header, main, footer", 13), "homepage text under 13 px").toEqual([]);
  });

  // clip-path clips an outline too, so a clipped link or button would hide the 2px focus ring:
  // a slanted control's fill sits on a clipped face inside it instead (components/ui/slant-face.tsx)
  test("no link or button on the homepage is clipped, so each shows its focus ring", async ({ page }) => {
    await openPage(page, "/");
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(":is(header, main, footer) :is(a, button)")]
        .filter((el) => getComputedStyle(el).clipPath !== "none")
        .map((el) => el.textContent?.trim() || el.getAttribute("aria-label")),
    );
    expect(clipped, "clipped controls").toEqual([]);
    // The rings themselves: ink on the light top bar, on its first link or a phone's Menu button
    const bar = page.getByRole("banner");
    await tabTo(page, bar.getByRole("link", { name: "PitWall home" }));
    await expect.poll(() => ring(bar.getByRole("link", { name: "PitWall home" }))).toEqual(INK_RING);
    const next =
      width(page) < HOME_LINKS
        ? bar.getByRole("button", { name: "Open menu" })
        : bar.getByRole("link", { name: "Standings" });
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
    await expect.poll(() => ring(next)).toEqual(INK_RING);
  });

  // The mockup's ask box: the ring goes round the whole form, field and button together, while either has the focus,
  // however it was reached. For the keyboard Ask's own ring adds a line down its left side, so the two can be told apart
  test("the ask form shows the focus ring while its field or Ask has the focus; Ask adds its own by Tab", async ({
    page,
  }) => {
    await page.route("**/api/v1/chat", (route) => route.fulfill({ status: 500, json: { detail: "down" } }));
    await openPage(page, "/");
    const form = page.locator("#ask form");
    const field = page.getByRole("textbox", { name: "Ask the race engineer" });
    const ask = page.locator("#ask button[type='submit']");
    await expect.poll(() => ring(form)).toMatchObject({ style: "none" });

    await tabTo(page, field);
    await expect.poll(() => ring(form)).toEqual(RING);
    // One ring, not two
    await expect.poll(() => ring(field)).toMatchObject({ style: "none" });

    await tabTo(page, ask);
    await expect.poll(() => ring(ask)).toEqual(RING);
    await expect.poll(() => ring(form)).toEqual(RING);
    // Ask's own can be seen: white down its left side, 2 to 4px off it, over the field
    const b = await ask.boundingBox();
    if (!b) throw new Error("no Ask button");
    const side = await page.screenshot({
      clip: { x: Math.floor(b.x) - 5, y: Math.round(b.y + b.height / 2), width: 5, height: 1 },
    });
    expect(await brightest(page, side), "the brightest pixel left of Ask").toBeGreaterThan(200);

    // Clicks: the page's top-left corner first, so the field's focus comes from the click alone
    await page.mouse.click(1, 1);
    await expect(ask).not.toBeFocused();
    await field.click();
    await expect.poll(() => ring(form)).toEqual(RING);
    await expect.poll(() => ring(field)).toMatchObject({ style: "none" });
    await ask.click();
    await expect(ask).toBeFocused();
    await expect.poll(() => ring(ask)).toMatchObject({ style: "none" });
    await expect.poll(() => ring(form)).toEqual(RING);
    // Off the box, no ring
    await page.mouse.click(1, 1);
    await expect.poll(() => ring(form)).toMatchObject({ style: "none" });
  });

  test("the wordmark, the headline and the credit start at one left edge, the page's gutter", async ({ page }) => {
    await openPage(page, "/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const lefts = await page.evaluate(() => {
      const textLeft = (el: Element | null) => {
        const words = document.createRange();
        if (el) words.selectNodeContents(el);
        return words.getBoundingClientRect().left;
      };
      return [
        document.querySelector('header a[aria-label="PitWall home"]')?.getBoundingClientRect().left ?? -1,
        document.querySelector("h1")?.getBoundingClientRect().left ?? -1,
        textLeft(document.querySelector("footer")),
      ];
    });
    // 3% of the window, 16 to 44px
    const gutter = Math.min(44, Math.max(16, width(page) * 0.03));
    for (const left of lefts) expect(Math.abs(left - gutter), `${left}px, for ${gutter}px`).toBeLessThan(1);
  });
});
