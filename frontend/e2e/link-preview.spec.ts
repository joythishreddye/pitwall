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

test("a race's link names the race and its winner, on a picture of the race", async ({ request, page }) => {
  const html = await (await request.get("/races/186", { headers: { "User-Agent": "Slackbot-LinkExpanding 1.0" } })).text();
  expect(meta(html, "og:title")).toBe("Italian Grand Prix 2026");
  expect(meta(html, "og:description")).toBe(
    "Andrea Kimi Antonelli won the 2026 Italian Grand Prix. See the race lap by lap, and ask an AI race engineer how it was won.",
  );
  expect(meta(html, "description")).toBe(meta(html, "og:description"));
  expect(meta(html, "og:site_name")).toBe("PitWall");
  expect(meta(html, "og:image:width")).toBe("1200");
  expect(meta(html, "og:image:height")).toBe("630");
  expect(meta(html, "og:image:alt")).toBe("Andrea Kimi Antonelli won the 2026 Italian Grand Prix: the race drawn across a chequered flag");
  expect(new URL(meta(html, "og:image")!).pathname).toBe("/races/186/card");
  expect(meta(html, "twitter:image")).toBe(meta(html, "og:image"));
  expect(meta(html, "twitter:card")).toBe("summary_large_image");
  await page.goto("/races/186");
  await expect(page).toHaveTitle("Italian Grand Prix 2026 · PitWall");
});

for (const [id, what] of [["186", "one car's race"], ["190", "the gap between two cars"]]) {
  test(`${what} is drawn at the size the race's link says, small enough for every app`, async ({ request }) => {
    const response = await request.get(`/races/${id}/card`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
    expect(response.headers()["cache-control"]).toContain("s-maxage=86400");
    const png = await response.body();
    // The width and height in a PNG's own header; WhatsApp drops a picture over 600 KB
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(500_000);
  });
}

test("every other way to write a picture's address leads to the one that's kept", async ({ request }) => {
  for (const odd of ["/races/186/card?x=1", "/races/0186/card", "/races/186.0/card", "/races/%31%38%36/card", "/races/0186/card?x=1"]) {
    const response = await request.get(odd, { maxRedirects: 0 });
    expect(response.status(), odd).toBe(308);
    expect(response.headers().location, odd).toBe("/races/186/card");
  }
  expect((await request.get("/races/186/card?x=2")).headers()["content-type"]).toBe("image/png");
});

for (const [id, why] of [["1388", "a race that hasn't run"], ["999999", "a race that doesn't exist"], ["0", "an id no race can have"], ["monza", "a word"]]) {
  test(`${why} gets the site's own picture`, async ({ request }) => {
    const response = await request.get(`/races/${id}/card`, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers()["cache-control"]).toBe("no-store");
    const site = await request.get(response.headers().location);
    expect(site.headers()["content-type"]).toBe("image/png");
  });
}

test("the card of a race that hasn't run promises no result and no laps", async ({ request }) => {
  const html = await (await request.get("/races/1388", { headers: { "User-Agent": "Slackbot-LinkExpanding 1.0" } })).text();
  expect(meta(html, "og:description")).toMatch(/^The 20\d\d .+ has no result yet\. It goes up here after the finish\.$/);
  expect(meta(html, "og:image")).not.toContain("/card");
});

for (const scraper of ["LinkedInBot/1.0", "WhatsApp/2.24", "Bluesky Cardyb/1.1", "http.rb/5.1.1 (Mastodon/4.2.0; +https://mastodon.example/)"]) {
  test(`${scraper.split(/[/ (]/)[0]} finds a race's card in the page's head`, async ({ request }) => {
    const html = await (await request.get("/races/190", { headers: { "User-Agent": scraper } })).text();
    const head = html.slice(0, html.indexOf("</head>"));
    expect(meta(head, "og:title")).toBe("Singapore Grand Prix 2026");
  });
}
