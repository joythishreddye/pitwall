import { expect, test, type Locator, type Page } from "@playwright/test";

// The site's shell (DESIGN.md, The shell): the top bar with the wordmark, 7 items and ASK THE ENGINEER, a phone bar
// with a Menu below 1100px, and the footer.
//
// floor-ok: the sidebar and phone tab bar retired with the old shell (DESIGN.md: they go on every page at once), so
// their visibility test and baselines became the full bar's and the phone bar's.
const SHELL = "header, footer";
// A fixed clock, so anything the page computes from today's date is the same on every run.
const NOW = new Date("2026-11-25T18:00:00Z");
// Where the full bar fits (site-header.tsx): below this the phone bar takes its place
const FULL_BAR = 1100;

// Nothing reaches the network beyond this machine, not even once: a request to any other host is aborted
// before it's sent, and the first test below then fails on it.
test.beforeEach(async ({ context, baseURL }) => {
  const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.hostname !== host,
    (route) => route.abort("blockedbyclient"),
  );
});

async function openHome(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.goto("/");
  await page.waitForLoadState("networkidle");
}

const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= FULL_BAR;

// DESIGN.md's focus ring (Accessibility): 2px solid white
const RING = { width: "2px", style: "solid", colour: "rgb(255, 255, 255)" };
const ring = (el: Locator) =>
  el.evaluate((node) => {
    const style = getComputedStyle(node);
    return { width: style.outlineWidth, style: style.outlineStyle, colour: style.outlineColor };
  });


test.describe("the shell", () => {
  test("no request leaves the machine, and none goes to the chat", async ({ page, baseURL }) => {
    const urls: string[] = [];
    page.on("request", (req) => urls.push(req.url()));
    await openHome(page);
    const origin = new URL(baseURL ?? "http://127.0.0.1").hostname;
    const outside = urls.filter((u) => !u.startsWith("data:") && new URL(u).hostname !== origin);
    expect(outside, "requests that left 127.0.0.1").toEqual([]);
    expect(urls.filter((u) => u.includes("/api/v1/chat"))).toEqual([]);
  });

  test("the full bar shows where it fits, the phone bar with a Menu below that", async ({ page }) => {
    await openHome(page);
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
      await expect(main.getByRole("link", { name: "HOME" })).toHaveAttribute("aria-current", "page");
      // The full bar's items and ASK fit on one row, with nothing pushed past the 1440 column's gutter
      const ask = page.getByRole("banner").getByRole("link", { name: "ASK THE ENGINEER" });
      const box = await ask.boundingBox();
      expect(box?.y).toBeLessThan(20);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) - 40 + 1);
    } else {
      await expect(main).toBeHidden();
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
    }
  });

  test("below the full bar, the Menu opens the 7 items, and Escape or a link closes it", async ({ page }) => {
    await openHome(page);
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
    await expect(items.first()).toHaveAttribute("aria-current", "page");
    for (const box of await items.evaluateAll((links) => links.map((l) => l.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByRole("banner")).toHaveScreenshot("menu-open.png");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "Menu" })).toHaveCount(0);

    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "STANDINGS" }).click();
    await expect(page).toHaveURL(/\/standings$/);
    await expect(page.getByRole("navigation", { name: "Menu" })).toHaveCount(0);
  });

  test("ASK THE ENGINEER goes to the question box on the homepage and to the chat elsewhere", async ({ page }) => {
    await openHome(page);
    const ask = page.getByRole("banner").getByRole("link", { name: /ask/i }).filter({ visible: true });
    await expect(ask).toHaveAttribute("href", "#ask");
    await page.clock.setFixedTime(NOW);
    await page.goto("/academy");
    const away = page.getByRole("banner").getByRole("link", { name: /ask/i }).filter({ visible: true });
    await expect(away).toHaveAttribute("href", "/chat");
    // The chat is reached without a reload: a mark on the window survives a client-side page change only
    await page.evaluate(() => Object.assign(window, { pitwallSameDocument: true }));
    await away.click();
    await expect(page).toHaveURL(/\/chat$/);
    expect(await page.evaluate(() => "pitwallSameDocument" in window), "the page reloaded").toBe(true);
  });

  // On the homepage the ask box's red Ask is the page's one red control, so the full bar's ASK there is an outline
  // button (it jumps to the box). The phone bar's short ASK, and the full bar's on every other page, stay red
  test("the full bar's ASK is quiet on the homepage, red on the phone bar and on other pages", async ({ page }) => {
    const RED = "rgb(217, 0, 27)";
    const face = () =>
      page
        .getByRole("banner")
        .getByRole("link", { name: /ask the engineer/i })
        .evaluate((a) => getComputedStyle(a.querySelector("svg")?.parentElement ?? a).backgroundColor);
    await openHome(page);
    if (wide(page)) expect(await face()).not.toBe(RED);
    else expect(await face()).toBe(RED);
    await page.clock.setFixedTime(NOW);
    await page.goto("/academy");
    expect(await face()).toBe(RED);
  });

  // On the homepage only, the space between the full bar's items is each link's own padding, so every gap is the
  // same: HOME and LIVE, centred in 44px boxes, once sat up to 6.5px further from their neighbours (the craft pass's
  // L10). Every other page keeps the shell's nav (the next test)
  test("the full bar's items sit the same distance apart", async ({ page }) => {
    await openHome(page);
    if (!wide(page)) return;
    const gaps = await page.getByRole("navigation", { name: "Main" }).evaluate((nav) => {
      const words = [...nav.querySelectorAll("a")].map((a) => {
        const r = document.createRange();
        r.selectNodeContents(a);
        return r.getBoundingClientRect();
      });
      return words.slice(1).map((w, i) => w.left - words[i].right);
    });
    expect(gaps).toHaveLength(6);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
  });

  // The homepage's padded nav is the homepage's own (DESIGN.md, The homepage): every other page keeps the shell's till
  // its own redesign, 44px boxes 28px apart, 40px after the wordmark, the active one underlined across its whole box
  // (Claude review, Dec 16: the homepage's spacing had moved every page's nav)
  test("on other pages the full bar's items keep their 44px boxes 28px apart, the active one underlined across it", async ({
    page,
  }) => {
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
    await openHome(page);
    const { bar, said } = await page.evaluate(() => ({
      bar: document.querySelector("header")?.getBoundingClientRect().height ?? 0,
      said: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--pw-header-h")),
    }));
    expect(bar).toBe(said);
  });

  test("every control in the shell is at least 44 by 44 px", async ({ page }) => {
    await openHome(page);
    const small = await page.evaluate((selector) => {
      const out: string[] = [];
      for (const root of document.querySelectorAll(selector))
        for (const el of root.querySelectorAll<HTMLElement>("a, button")) {
          const box = el.getBoundingClientRect();
          if (box.width === 0) continue;
          if (box.height < 44 || box.width < 44)
            out.push(`${box.width}x${box.height}px "${el.textContent?.trim() || el.getAttribute("aria-label")}"`);
        }
      return out;
    }, SHELL);
    expect(small, "shell controls under 44 by 44 px").toEqual([]);
  });

  // The full bar needs about 1080px with its gutters (site-header.tsx), so at 1100 its 7 items stay clear of ASK
  test("the full bar fits from 1100px, its items clear of ASK THE ENGINEER", async ({ page }) => {
    await page.setViewportSize({ width: FULL_BAR, height: 800 });
    await openHome(page);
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

  // DESIGN.md's gutters: 16px on a phone, 40px from 768px, as the page below the bar uses
  test("the top bar's wordmark lines up with the page's column", async ({ page }) => {
    await openHome(page);
    const width = page.viewportSize()?.width ?? 0;
    const left = await page
      .getByRole("link", { name: "PitWall home", exact: true })
      .filter({ visible: true })
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(left).toBe(width >= 768 ? 40 : 16);
  });

  // clip-path clips an outline too, so a clipped link or button would hide the 2px focus ring (DESIGN.md call 5):
  // a slanted control's fill sits on a clipped face inside it instead (components/ui/slant-face.tsx)
  test("no link or button on the homepage is clipped, so each shows its focus ring", async ({ page }) => {
    await openHome(page);
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("header a, header button, main a, main button")]
        .filter((el) => getComputedStyle(el).clipPath !== "none")
        .map((el) => el.textContent?.trim() || el.getAttribute("aria-label")),
    );
    expect(clipped, "clipped controls").toEqual([]);
    // The ring itself: a focused link in the ask box (dark on the light homepage) draws its 2px white outline
    const button = page.locator("#ask").getByRole("link", { name: "Open the chat" });
    await button.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
    // Polled: one run read the button's style before its ring applied
    await expect
      .poll(() =>
        button.evaluate((el) => {
          const style = getComputedStyle(el);
          return { width: style.outlineWidth, style: style.outlineStyle, colour: style.outlineColor };
        }),
      )
      .toEqual({ width: "2px", style: "solid", colour: "rgb(255, 255, 255)" });
  });

  // Buttons and text boxes too (globals.css, Focus ring): an outline rule for form controls once outranked the ring,
  // so none of them showed it. A click shows no ring, a text box's included (browsers count that as keyboard focus)
  test("Tab shows the focus ring on a button and on the question box, and a click shows none", async ({ page }) => {
    await openHome(page);
    // The ask box's button: the box stays dark on the light homepage, so its ring stays white
    // A click on it asks, and an answer that fails turns it to Retry (the question back in the box)
    const line = page.locator("#ask").getByRole("button", { name: /^(Ask|Retry)$/ });
    const box = page.getByRole("textbox", { name: "Ask the race engineer" });
    // Each control keeps its own border when focused: a focus rule once turned it a retired grey (#2B2B2B)
    const border = (el: Locator) => el.evaluate((node) => getComputedStyle(node).borderTopColor);
    const boxBorder = await border(box);

    await line.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(line).toBeFocused();
    await expect.poll(() => ring(line)).toEqual(RING);

    await box.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(box).toBeFocused();
    await expect.poll(() => ring(box)).toEqual(RING);

    // Clicks: the top-left corner of the bar first, so the box's focus comes from the click alone
    await page.mouse.click(1, 1);
    await box.click();
    await expect(box).toBeFocused();
    await expect.poll(() => ring(box)).toMatchObject({ style: "none" });
    expect(await border(box), "the question box keeps its border when clicked").toBe(boxBorder);
    await line.click();
    await expect(line).toBeFocused();
    await expect.poll(() => ring(line)).toMatchObject({ style: "none" });
  });

  test("the first Tab reaches SKIP TO CONTENT, seen only then, and it jumps past the top bar", async ({ page }) => {
    await openHome(page);
    const skip = page.getByRole("link", { name: "SKIP TO CONTENT" });
    // Out of sight until the keyboard reaches it
    expect((await skip.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expect.poll(async () => (await skip.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect.poll(() => ring(skip)).toEqual(RING);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
    // The next stop is on the page, past the bar's
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.closest("main") != null), "focus is on the page").toBe(
      true,
    );
  });

  test("Escape in the open menu takes focus back to the Menu button", async ({ page }) => {
    await openHome(page);
    if (wide(page)) {
      await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
      return;
    }
    await page.getByRole("button", { name: "Open menu" }).click();
    const link = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "STANDINGS" });
    await link.focus();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "Menu" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  });

  test("no text in the shell is under 13 px, or 12 px on a phone", async ({ page }) => {
    await openHome(page);
    const floor = (page.viewportSize()?.width ?? 0) < 768 ? 12 : 13;
    const small = await page.evaluate(
      ([selector, min]) => {
        const out: string[] = [];
        for (const root of document.querySelectorAll(selector as string)) {
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const el = n.parentElement;
            if (!el || !n.nodeValue?.trim() || el.getClientRects().length === 0) continue;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (size < (min as number)) out.push(`${size}px "${n.nodeValue.trim()}"`);
          }
        }
        return out;
      },
      [SHELL, floor] as const,
    );
    expect(small, `shell text under ${floor} px`).toEqual([]);
  });

  test("the shell shows no LIVE label or pulsing live dot outside a session", async ({ page }) => {
    await openHome(page);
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

  // Baselines of the top bar at each width (an approval point: see DESIGN.md, Checks). The page content isn't
  // in them, so the homepage can change without touching these.
  test("the top bar matches its approved screenshots", async ({ page }) => {
    await openHome(page);
    await expect(page.getByRole("banner")).toHaveScreenshot("topbar.png");
  });
});
