import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RaceCard } from "@/components/race/race-card";
import { RaceDetailSchema } from "@/lib/schemas/races";
import nextConfig from "@/next.config";
import { CARD, HEADLINE, LINE, raceCard, sizeOf } from "./card";
import { endsStory } from "./ends";
import { raceLaps, type Replay } from "./laps";
import { resultOf } from "./result";
import { storyOf } from "./story";

const monza = RaceDetailSchema.parse(JSON.parse(readFileSync("e2e/fixtures/api/races-186.json", "utf8")));

describe("raceCard", () => {
  it("names the race and its winner, and offers the laps it has", () => {
    expect(raceCard(monza)).toEqual({
      title: "Italian Grand Prix 2026",
      description: "Andrea Kimi Antonelli won the 2026 Italian Grand Prix. See the race lap by lap, and ask an AI race engineer how it was won.",
      picture: { width: 1200, height: 630, type: "image/png", alt: "Andrea Kimi Antonelli won the 2026 Italian Grand Prix: the race drawn across a chequered flag" },
    });
  });

  it("promises no laps for a race without a lap file", () => {
    expect(raceCard({ ...monza, season: 1990 }).description).toBe("Andrea Kimi Antonelli won the 1990 Italian Grand Prix. See the full result, and ask an AI race engineer how it was won.");
  });

  it("promises no result for a race that hasn't run, and no picture of one", () => {
    const { description, picture } = raceCard({ ...monza, results: [] });
    expect(description).toBe("The 2026 Italian Grand Prix has no result yet. It goes up here after the finish.");
    expect(picture).toBeNull();
  });
});

describe("the scrapers that read only a page's head", () => {
  const waits = (agent: string) => (nextConfig.htmlLimitedBots as RegExp).test(agent);

  it("get the card there", () => {
    for (const agent of [
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      "Twitterbot/1.0",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "TelegramBot (like TwitterBot)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "WhatsApp/2.24",
      "Bluesky Cardyb/1.1",
      "http.rb/5.1.1 (Mastodon/4.2.0; +https://mastodon.example/)",
      "bot",
    ])
      expect(waits(agent), agent).toBe(true);
  });

  it("aren't people's phones: nobody waits for a card they won't see", () => {
    for (const agent of [
      "Mozilla/5.0 (Linux; Android 11; CUBOT KINGKONG 5 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1",
    ])
      expect(waits(agent), agent).toBe(false);
  });
});

/** How wide a font sets some words, in its own size, from the .ttf the picture is drawn with. A letter it lacks throws. */
function widthsIn(file: string) {
  const font = readFileSync(`app/fonts/${file}`);
  const tables = new Map(Array.from({ length: font.readUInt16BE(4) }, (_, i) => [font.toString("latin1", 12 + i * 16, 16 + i * 16), font.readUInt32BE(20 + i * 16)]));
  const at = (name: string) => tables.get(name) as number;
  const em = font.readUInt16BE(at("head") + 18);
  const measured = font.readUInt16BE(at("hhea") + 34);
  // The letters by their Unicode numbers: the character map's Windows table, in segments
  const cmap = at("cmap");
  const records = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, i) => cmap + 4 + i * 8);
  const map = cmap + font.readUInt32BE((records.find((r) => font.readUInt16BE(r) === 3 && font.readUInt16BE(r + 2) === 1) as number) + 4);
  expect(font.readUInt16BE(map)).toBe(4);
  const segments = font.readUInt16BE(map + 6) / 2;
  const glyph = (code: number) => {
    const s = Array.from({ length: segments }, (_, i) => i).find((i) => code <= font.readUInt16BE(map + 14 + i * 2)) ?? 0;
    const start = font.readUInt16BE(map + 16 + (segments + s) * 2);
    const delta = font.readUInt16BE(map + 16 + (2 * segments + s) * 2);
    const offset = map + 16 + (3 * segments + s) * 2;
    if (code < start) return 0;
    if (font.readUInt16BE(offset) === 0) return (code + delta) & 0xffff;
    const listed = font.readUInt16BE(offset + font.readUInt16BE(offset) + (code - start) * 2);
    return listed && (listed + delta) & 0xffff;
  };
  return (words: string, spacing = 0) =>
    [...words].reduce((sum, letter) => {
      const g = glyph(letter.codePointAt(0) as number);
      if (!g) throw new Error(`${file} has no "${letter}" (${words})`);
      return sum + font.readUInt16BE(at("hmtx") + Math.min(g, measured - 1) * 4) / em + spacing;
    }, 0);
}

describe("every race's picture", () => {
  const races = readdirSync("public/replays")
    .filter((name) => /^\d{4}$/.test(name))
    .flatMap((season) => readdirSync(`public/replays/${season}`).filter((name) => /^\d\d\.json$/.test(name)).map((name) => `${season}/${name}`))
    .map((name) => {
      const file = JSON.parse(readFileSync(`public/replays/${name}`, "utf8")) as Replay;
      const race = raceLaps(file);
      return { name: `${file.season} ${file.race}`, race, story: storyOf(race) };
    });
  const heavy = widthsIn("barlow-condensed-800-latin.ttf");
  const text = widthsIn("barlow-500-latin.ttf");
  const strong = widthsIn("barlow-600-latin.ttf");
  const room = CARD.width - 2 * CARD.side;

  it("holds its headline and its line, in letters the fonts have", () => {
    expect(races.length).toBeGreaterThanOrEqual(196);
    for (const { name, story } of races) {
      expect(heavy(story.headline, HEADLINE.spacing) * sizeOf(story.headline, HEADLINE), `${name}: ${story.headline}`).toBeLessThanOrEqual(room);
      expect(text(story.line) * sizeOf(story.line, LINE), `${name}: ${story.line}`).toBeLessThanOrEqual(room);
    }
  });

  it("holds the race's name beside the site's", () => {
    const site = 50 + 14 + heavy("PitWall") * 42;
    for (const { name } of races) expect(strong(name) * 32, name).toBeLessThan(room - site - 40);
  });

  it("draws, whichever story it tells", () => {
    const views = new Set<string>();
    for (const { name, race, story } of races) {
      views.add(story.view.kind);
      const drawn = renderToStaticMarkup(createElement(RaceCard, { name, race, story, colour: () => "#26F4D2" }));
      expect(drawn, name).toContain(story.headline.replaceAll("'", "&#x27;"));
      expect(drawn, name).not.toMatch(/NaN|undefined|Infinity/);
    }
    // One car's race, and the gap between two on a split flag
    expect([...views].sort()).toEqual(["drive", "gap"]);
  });

  it("draws a race whose laps aren't in yet, from its result", () => {
    const race = resultOf(monza.results, null)?.race;
    if (!race) throw new Error("Monza has a result");
    expect(race.ends).toBe(true);
    const story = endsStory(race, "none");
    expect(story.headline).toBe("Antonelli wins from 19th.");
    expect(heavy(story.headline, HEADLINE.spacing) * sizeOf(story.headline, HEADLINE)).toBeLessThanOrEqual(room);
    expect(text(story.line) * sizeOf(story.line, LINE), story.line).toBeLessThanOrEqual(room);
    const drawn = renderToStaticMarkup(createElement(RaceCard, { name: "2026 Italian Grand Prix", race, story, colour: () => "#26F4D2" }));
    expect(drawn).toContain(story.headline);
    expect(drawn).not.toMatch(/NaN|undefined|Infinity/);
  });
});
