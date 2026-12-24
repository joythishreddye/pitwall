import { describe, expect, it } from "vitest";
import {
  afterRaceMeta,
  afterRaceStandfirst,
  championStandfirst,
  championStats,
  countdownBoxes,
  decidedChampion,
  formatPoints,
  gridPlace,
  gridWords,
  heroPhotoSrcSet,
  holdsGrandPrix,
  nextRace,
  offSeasonChampion,
  racesAfter,
  ordinal,
  pointsBehind,
  raceStartInstant,
  raceWeekName,
  radioLines,
  roundOf,
  splitStartText,
  splitWinTitle,
  standingsRound,
  startInZone,
  weekendSpan,
  weekendZone,
} from "./home";
import type { BriefingLine, SessionSlot } from "./schemas/briefing";

function session(name: string, startText: string | null): SessionSlot {
  return { name, label: name, date: "2026-12-04", start: null, startText, state: "later" };
}

function line(tag: string, call: string, codes: string[] = []): BriefingLine {
  return {
    tag,
    call,
    detail: "",
    drivers: codes.map((code) => ({ code, headshotUrl: null, teamId: null })),
    icon: null,
    teamId: null,
  };
}

const ABU_DHABI = [
  session("practice_1", "Fri 4 Dec, 1:30 am PST"),
  session("practice_2", "Fri 4 Dec, 5:00 am PST"),
  session("practice_3", "Sat 5 Dec, 2:30 am PST"),
  session("qualifying", "Sat 5 Dec, 6:00 am PST"),
  session("race", "Sun 6 Dec, 5:00 am PST"),
];

describe("roundOf and standingsRound", () => {
  it("reads the round from an eyebrow or a meta line", () => {
    expect(roundOf("AFTER THE RACE · ROUND 22 OF 23")).toEqual({ round: 22, of: 23 });
    expect(roundOf("Final standings after round 23 of 23")).toEqual({ round: 23, of: 23 });
    expect(roundOf("OFF-SEASON")).toBeNull();
  });

  it("wants the race just run, the one before this week's, or the season's last", () => {
    expect(standingsRound({ view: "after_race", eyebrow: "AFTER THE RACE · ROUND 22 OF 23", meta: "" })).toBe(22);
    expect(standingsRound({ view: "race_week", eyebrow: "RACE WEEK · ROUND 23 OF 23", meta: "" })).toBe(22);
    expect(standingsRound({ view: "race_week", eyebrow: "RACE WEEK · ROUND 1 OF 23", meta: "" })).toBe(0);
    expect(
      standingsRound({ view: "off_season", eyebrow: "OFF-SEASON", meta: "Final standings after round 23 of 23" }),
    ).toBe(23);
    expect(standingsRound({ view: "off_season", eyebrow: "OFF-SEASON", meta: "The 2026 season" })).toBeNull();
  });
});

describe("the weekend", () => {
  it("splits a briefing time into its day, time and zone", () => {
    expect(splitStartText("Fri 4 Dec, 1:30 am PST")).toEqual({ day: "Fri 4 Dec", time: "1:30 am", zone: "PST" });
    expect(splitStartText("Sun 29 Nov, 10:00 pm +0530")).toEqual({ day: "Sun 29 Nov", time: "10:00 pm", zone: "+0530" });
    expect(splitStartText(null)).toBeNull();
    expect(splitStartText("2026-12-04")).toBeNull();
  });

  it("spans the first session's day to the last's, naming the month once when it's the same", () => {
    expect(weekendSpan(ABU_DHABI)).toBe("Fri 4 to Sun 6 Dec");
    expect(weekendSpan([session("practice_1", "Fri 30 Oct, 6:30 pm PDT"), session("race", "Sun 1 Nov, 1:00 pm PST")]))
      .toBe("Fri 30 Oct to Sun 1 Nov");
    expect(weekendSpan([session("race", "Sun 6 Dec, 5:00 am PST")])).toBe("Sun 6 Dec");
    expect(weekendSpan([])).toBeNull();
    expect(weekendSpan([session("race", null)])).toBeNull();
  });

  it("gives the weekend one zone only when every session's time is in it", () => {
    expect(weekendZone(ABU_DHABI)).toBe("PST");
    // A session with no time yet doesn't change the zone the others are in
    expect(weekendZone([...ABU_DHABI, session("sprint", null)])).toBe("PST");
    // Across a clock change (Mexico City 2026, read in Los Angeles): each time keeps its own zone
    expect(weekendZone([session("practice_1", "Fri 30 Oct, 6:30 pm PDT"), session("race", "Sun 1 Nov, 1:00 pm PST")]))
      .toBeNull();
    expect(weekendZone([])).toBeNull();
  });

  // floor-ok: race week's hero no longer shows what's at stake (DESIGN.md: the stats or the countdown, not both; the
  // brief's change 2), so the stakes helpers and their test went with it
});

describe("the hero's words", () => {
  it("splits a win into the winner and the rest", () => {
    expect(splitWinTitle("Antonelli wins in Lusail")).toEqual({ name: "Antonelli", sub: "wins in Lusail" });
    expect(splitWinTitle("The 2026 season")).toEqual({ name: "The 2026 season", sub: null });
  });

  it("names race week's race without Grand Prix, over the season finale or Grand Prix", () => {
    expect(raceWeekName("Abu Dhabi Grand Prix", { round: 23, of: 23 })).toEqual({
      name: "Abu Dhabi",
      sub: "The season finale",
    });
    // An adjective name keeps "Grand Prix" under it, the opener included
    expect(raceWeekName("Australian Grand Prix", { round: 1, of: 23 })).toEqual({
      name: "Australian",
      sub: "Grand Prix",
    });
    expect(raceWeekName("Qatar Grand Prix", { round: 22, of: 23 })).toEqual({ name: "Qatar", sub: "Grand Prix" });
    expect(raceWeekName("Grand Prix", null)).toEqual({ name: "Grand Prix", sub: "Grand Prix" });
  });

  it("builds the after-race meta from the race, its round and its day", () => {
    expect(
      afterRaceMeta("Qatar Grand Prix · Lusail International Circuit · Sun 29 Nov", "AFTER THE RACE · ROUND 22 OF 23"),
    ).toBe("Qatar Grand Prix · Round 22 of 23 · Sun 29 Nov");
    expect(afterRaceMeta("Qatar Grand Prix", "AFTER THE RACE")).toBe("Qatar Grand Prix");
  });

  it("says ordinals and grid slots as a commentator would", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "101st",
    ]);
    expect(gridWords(1)).toBe("pole");
    expect(gridWords(2)).toBe("second on the grid");
    expect(gridWords(10)).toBe("tenth on the grid");
    expect(gridWords(11)).toBe("11th on the grid");
    expect(gridWords(22)).toBe("22nd on the grid");
    expect(gridWords(0)).toBe("the pit lane");
    expect(gridWords(null)).toBeNull();
  });

  it("says a grid place on its own in a word or two", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(gridPlace)).toEqual([
      "pole",
      "second",
      "third",
      "fourth",
      "fifth",
      "sixth",
      "seventh",
      "eighth",
      "ninth",
      "tenth",
    ]);
    expect([11, 21, 22].map(gridPlace)).toEqual(["11th", "21st", "22nd"]);
    expect(gridPlace(0)).toBe("the pit lane");
    expect(gridPlace(null)).toBeNull();
  });

  it("writes the standfirst from the grid, the win count and the margin", () => {
    expect(
      afterRaceStandfirst({
        winner: "Antonelli",
        grid: 2,
        wins: 10,
        season: 2026,
        second: { name: "Russell", ms: 5069685 },
        winnerMs: 5038209,
      }),
    ).toBe("From second on the grid to Antonelli's 10th win of 2026, 31.476 seconds ahead of Russell.");
    // Standings from before this race: no win count; second a lap down: no margin
    expect(
      afterRaceStandfirst({
        winner: "Russell",
        grid: 1,
        wins: null,
        season: 2026,
        second: { name: "Norris", ms: null },
        winnerMs: 5038209,
      }),
    ).toBe("Russell won from pole.");
    expect(
      afterRaceStandfirst({ winner: "X", grid: null, wins: 1, season: 2026, second: null, winnerMs: null }),
    ).toBeNull();
  });
});

describe("the championships", () => {
  it("finds a decided champion, never an open title or last season's", () => {
    expect(decidedChampion([line("TITLE", "Antonelli is champion: 111 points clear.", ["ANT"])])).toBe("ANT");
    expect(decidedChampion([line("CHAMPION", "Antonelli is the 2026 champion.", ["ANT"])])).toBe("ANT");
    expect(decidedChampion([line("TITLE", "Antonelli leads by 98 with two races left.", ["ANT"])])).toBeNull();
    expect(decidedChampion([line("TITLE", "Antonelli is the reigning champion.", ["ANT"])])).toBeNull();
    expect(decidedChampion([line("RESULT", "Antonelli is champion.", ["ANT"])])).toBeNull();
  });

  it("names the off-season hero's champion only once the season's last round is in and he leads it", () => {
    const champion = line("CHAMPION", "Antonelli is the 2026 champion.", ["ANT"]);
    const lines = [champion, line("NEXT SEASON", "2027's dates aren't in my data yet.")];
    const final = { meta: "Final standings after round 23 of 23", lines };
    const fight = { afterRound: 23, drivers: [{ code: "ANT" }, { code: "VER" }] };
    expect(offSeasonChampion(final, fight)).toEqual({ code: "ANT", line: champion });
    // A title fight stopped short, a meta short of the last round, another leader, an open title: no champion
    expect(offSeasonChampion(final, { ...fight, afterRound: 22 })).toBeNull();
    expect(offSeasonChampion({ ...final, meta: "Standings after round 22 of 23" }, fight)).toBeNull();
    expect(offSeasonChampion(final, { ...fight, drivers: [{ code: "VER" }] })).toBeNull();
    expect(
      offSeasonChampion({ ...final, lines: [line("TITLE", "Antonelli leads by 98.", ["ANT"])] }, fight),
    ).toBeNull();
    // Told by a TITLE line when there's no CHAMPION line
    const title = line("TITLE", "Antonelli is champion: 104 points clear.", ["ANT"]);
    expect(offSeasonChampion({ ...final, lines: [title] }, fight)).toEqual({ code: "ANT", line: title });
  });

  it("leaves out of TEAM RADIO the lines told elsewhere on the page", () => {
    const lines = [line("RACE WEEK", "Race week: Abu Dhabi."), line("TITLE", "Antonelli is champion.")];
    expect(radioLines(lines, ["RACE WEEK"]).map((l) => l.tag)).toEqual(["TITLE"]);
    expect(radioLines(lines, [undefined]).map((l) => l.tag)).toEqual(["RACE WEEK", "TITLE"]);
  });

  it("writes points behind with a minus sign, and points as integers", () => {
    expect(pointsBehind(316, 427)).toBe("−111");
    expect(pointsBehind(427, 427)).toBeNull();
    // A half-points race keeps its half in the gap, as in the totals
    expect(pointsBehind(99.5, 100)).toBe("−0.5");
    expect(formatPoints(427)).toBe("427");
    expect(formatPoints(12.5)).toBe("12.5");
  });

  it("says the champion's total and margin once his stats carry the wins", () => {
    const champion = { surname: "Antonelli", points: 445 };
    expect(championStandfirst(champion, { surname: "Verstappen", points: 341 })).toBe(
      "Antonelli finished the season on 445 points, 104 clear of Verstappen.",
    );
    expect(championStandfirst({ surname: "Antonelli", points: 445.5 }, { surname: "Verstappen", points: 441 })).toBe(
      "Antonelli finished the season on 445.5 points, 4.5 clear of Verstappen.",
    );
    // Level on points: won on countback, the wins left to the stats (the engineer's line would say them twice)
    expect(championStandfirst(champion, { surname: "Verstappen", points: 445 })).toBe(
      "Antonelli finished the season level with Verstappen on 445 points and took the title on countback.",
    );
    // No runner-up, or a table that isn't the final order: the engineer's line says it
    expect(championStandfirst(champion, undefined)).toBeNull();
    expect(championStandfirst(champion, { surname: "Verstappen", points: 450 })).toBeNull();
  });

  it("gives the champion's wins, podiums and starts from pole, all three or none", () => {
    expect(championStats({ wins: 10, podiums: 18, poles: 9 })).toEqual([
      { value: "10", label: "WINS" },
      { value: "18", label: "PODIUMS" },
      { value: "9", label: "STARTS ON POLE" },
    ]);
    expect(championStats({ wins: 1, podiums: 1, poles: 1 }).map((s) => s.label)).toEqual([
      "WIN",
      "PODIUM",
      "START ON POLE",
    ]);
    // A round without results leaves podiums and poles uncounted: then none show, and the engineer's line says his
    // wins (DESIGN.md: three stats). An older API sends none
    expect(championStats({ wins: 4, podiums: null, poles: null })).toEqual([]);
    expect(championStats({ wins: 4, podiums: 9, poles: null })).toEqual([]);
    expect(championStats({})).toEqual([]);
    expect(championStats(undefined)).toEqual([]);
  });
});

describe("the countdown and the next race", () => {
  it("shows days, hours, minutes and seconds in two digits, zeros once it's run out", () => {
    expect(countdownBoxes({ days: 4, hours: 3, minutes: 9, seconds: 7 })).toEqual(["04", "03", "09", "07"]);
    expect(countdownBoxes({ days: 0, hours: 0, minutes: 0, seconds: 59 })).toEqual(["00", "00", "00", "59"]);
    expect(countdownBoxes(null)).toEqual(["00", "00", "00", "00"]);
  });

  it("reads a calendar start as UTC", () => {
    expect(raceStartInstant("2026-12-06", "13:00:00")?.toISOString()).toBe("2026-12-06T13:00:00.000Z");
    expect(raceStartInstant("2026-12-06", "13:00:00Z")?.toISOString()).toBe("2026-12-06T13:00:00.000Z");
    expect(raceStartInstant("2026-12-06", null)).toBeNull();
  });

  it("picks the first race still ahead, and keeps one under way", () => {
    const races = [
      { id: 195, date: "2026-11-29", time: "16:00:00" },
      { id: 1388, date: "2026-12-06", time: "13:00:00" },
      { id: 9, date: "2026-12-13", time: null },
    ];
    expect(nextRace(races, Date.parse("2026-11-30T00:00:00Z"))?.id).toBe(1388);
    expect(nextRace(races, Date.parse("2026-11-29T17:00:00Z"))?.id).toBe(195);
    // A race with no start time yet still counts, by its date, until its day ends
    expect(nextRace(races, Date.parse("2026-12-07T00:00:00Z"))?.id).toBe(9);
    expect(nextRace(races, Date.parse("2026-12-13T23:00:00Z"))?.id).toBe(9);
    expect(nextRace(races, Date.parse("2026-12-14T00:00:00Z"))).toBeNull();
    // An untimed race orders by its date: before a later timed one
    const opener = [
      { id: 2, date: "2027-03-14", time: "05:00:00" },
      { id: 1, date: "2027-03-07", time: null },
    ];
    expect(nextRace(opener, Date.parse("2027-03-01T00:00:00Z"))?.id).toBe(1);
  });

  it("never names the race just run as the next one, even inside its 3 hours", () => {
    const races = [
      { id: 195, date: "2026-11-29", time: "16:00:00" },
      { id: 1388, date: "2026-12-06", time: "13:00:00" },
    ];
    // A briefing written 2 hours after Qatar's lights out
    const now = Date.parse("2026-11-29T18:00:00Z");
    expect(nextRace(racesAfter(races, 195), now)?.id).toBe(1388);
    expect(racesAfter(races, 1388)).toEqual([]);
    // A race id the calendar doesn't hold leaves the calendar as it is
    expect(racesAfter(races, 7)).toEqual(races);
  });

  it("writes a start in the reader's zone", () => {
    expect(startInZone(new Date("2026-12-06T13:00:00Z"), "America/Los_Angeles")).toBe("Sun 6 Dec · 5:00 am PST");
    expect(startInZone(new Date("2026-12-06T13:00:00Z"), "UTC")).toBe("Sun 6 Dec · 1:00 pm UTC");
  });
});

describe("standings that hold their round's Grand Prix", () => {
  const table = (round: number, wins: number[]) => ({ round, driver_standings: wins.map((w) => ({ wins: w })) });

  it("holds it when the wins reach the round", () => {
    expect(holdsGrandPrix(table(22, [10, 6, 4, 2, 0]))).toBe(true);
  });

  it("doesn't after a sprint stored before its Grand Prix: a win short of the round", () => {
    expect(holdsGrandPrix(table(22, [9, 6, 4, 2, 0]))).toBe(false);
  });

  it("doesn't with no round or no drivers", () => {
    expect(holdsGrandPrix(table(0, []))).toBe(false);
    expect(holdsGrandPrix({ round: 3, driver_standings: null })).toBe(false);
  });
});

describe("the hero photo", () => {
  const ant =
    "https://media.formula1.com/d_driver_fallback_image.png/content/dam/fom-website/drivers/K/ANDANT01_Kimi_Antonelli/andant01.png.transform/2col/image.png";

  it("offers F1's 206, 432 and 658px photos of the same driver, so the desktop hero isn't stretched", () => {
    expect(heroPhotoSrcSet(ant)?.split(", ")).toEqual([
      ant + " 206w",
      ant.replace("/2col/", "/4col/") + " 432w",
      ant.replace("/2col/", "/6col/") + " 658w",
    ]);
  });

  it("starts from the API's own 1col link too", () => {
    expect(heroPhotoSrcSet(ant.replace("/2col/", "/1col/"))).toBe(heroPhotoSrcSet(ant));
  });

  it("leaves a link that isn't one of F1's sized photos alone", () => {
    expect(heroPhotoSrcSet("https://example.com/photo.png")).toBeUndefined();
  });
});
