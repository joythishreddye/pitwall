import { expect, test } from "@playwright/test";

// The browser tab and a phone's home screen show PitWall's mark (the header's red tile with the radio icon),
// not the starter template's triangle: the served HTML links an SVG icon and a 180px Apple touch icon, and
// each one, like /favicon.ico, is served with its image type. The test reads the HTML with no browser, then
// the files' own headers: the favicon holds PitWall's 16, 32 and 48px frames (the starter's held 4), and the
// Apple icon is 180px square.
function links(html: string, rel: string): string[] {
  return [...html.matchAll(new RegExp(`<link rel="${rel}" href="([^"]*)"`, "g"))].map((tag) => tag[1]);
}

test("each page links PitWall's icons, and each one is served", async ({ request }) => {
  const html = await (await request.get("/standings")).text();
  const icon = links(html, "icon").find((href) => href.startsWith("/icon.svg"));
  const apple = links(html, "apple-touch-icon").find((href) => href.startsWith("/apple-icon.png"));
  expect(icon, "an SVG icon link").toBeDefined();
  expect(apple, "a 180px apple-touch-icon link").toBeDefined();
  expect(html).toMatch(/<link rel="apple-touch-icon" href="[^"]*" sizes="180x180"/);

  for (const [path, type] of [
    [icon!, "image/svg+xml"],
    [apple!, "image/png"],
    ["/favicon.ico", "image/x-icon"],
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toBe(type);
  }

  // An ICO directory: a 6-byte header (its count at byte 4), then 16 bytes a frame, the width first (0 = 256)
  const ico = await (await request.get("/favicon.ico")).body();
  const frames = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i] || 256);
  expect(frames.sort((a, b) => a - b)).toEqual([16, 32, 48]);
  // A PNG's IHDR: width and height at bytes 16 and 20
  const png = await (await request.get(apple!)).body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
});
