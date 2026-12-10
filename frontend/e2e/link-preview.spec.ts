import { expect, test } from "@playwright/test";

// A PitWall link shared on LinkedIn, Slack or X shows a card: the served HTML names a 1200x630 preview image
// with its alt text, the site's name and a large-image card. The test reads that HTML with no browser, as
// titles.spec.ts does, then fetches the image the tags point at. Next writes the image's URL against the
// deployment's own address, so only its path is requested here.
function meta(html: string, key: string): string | undefined {
  const tag = html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`));
  return tag?.[1];
}

for (const path of ["/", "/standings"]) {
  test(`${path} names a preview image for shared links`, async ({ request }) => {
    const html = await (await request.get(path)).text();
    expect(meta(html, "og:site_name")).toBe("PitWall");
    expect(meta(html, "og:type")).toBe("website");
    expect(meta(html, "description")).toMatch(/^Formula 1 /);
    expect(meta(html, "og:description")).toBe(meta(html, "description"));
    expect(meta(html, "twitter:card")).toBe("summary_large_image");
    expect(meta(html, "og:image:width")).toBe("1200");
    expect(meta(html, "og:image:height")).toBe("630");
    expect(meta(html, "og:image:alt")).toMatch(/^PitWall/);

    const image = meta(html, "og:image");
    expect(image, "og:image").toBeDefined();
    const response = await request.get(new URL(image!).pathname);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
  });
}

// The homepage keeps the site's default title, and a shared link's card shows the same words
test("/ names PitWall in its title and in its card's title", async ({ request }) => {
  const html = await (await request.get("/")).text();
  expect(html.match(/<title>([^<]*)<\/title>/)?.[1]).toBe("PitWall — AI Race Engineer");
  expect(meta(html, "og:title")).toBe("PitWall — AI Race Engineer");
});
