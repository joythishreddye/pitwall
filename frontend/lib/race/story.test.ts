import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { raceLaps, type Replay, type ReplayDriver, type ReplayEvent } from "./laps";
import { answersOf, driveLine, gapLine, ordinal, storyOf, tookLead } from "./story";

const replays = new URL("../../public/replays/", import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(name, replays), "utf8"));
const file = (round: number, season = 2026) => read(`${season}/${String(round).padStart(2, "0")}.json`) as Replay;
/** Every race with a lap file: its season and round. */
const RACES = readdirSync(replays)
  .filter((name) => /^\d{4}$/.test(name))
  .flatMap((season) => (read(`${season}/index.json`).rounds as number[]).map((round) => [Number(season), round] as const));

/** `n` laps of 90 seconds, with the seconds added on some of them. */
const laps = (n: number, added: Record<number, number> = {}) => Array.from({ length: n }, (_, i) => 90 + (added[i + 1] ?? 0));
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

/** A finisher in `pos`; its official time is its laps' own sum unless told otherwise. */
function car(last: string, pos: number, grid: number, laptimes: number[], more: Partial<ReplayDriver> = {}): ReplayDriver {
  return {
    code: last, name: last, last, team: "", teamId: "", number: "", pos, grid, status: "Finished", laps: laptimes.length,
    raceTime: sum(laptimes), laptimes, stops: [], stints: [[1, laptimes.length, "H", 0]], ...more,
  };
}

/** Slow cars that fill the grid's other places, and are lapped. */
const others = (n: number, from: number, grids: number[]) =>
  grids.map((g, i) => car(`Other${g}`, from + i, g, laps(n - 1, { 1: 100 + g }), { status: "Lapped" }));

/** A race whose stops are known, even when nobody made one. */
const race = (n: number, drivers: ReplayDriver[], rc: Partial<ReplayEvent>[] = []) => ({
  ...raceLaps({
    season: 2026, round: 1, race: "", circuit: "", circuitId: "", date: "", laps: n, drivers,
    rc: rc.map((e) => ({ t: 0, lap: 1, kind: "", msg: "", ...e })),
  }),
  stops: true,
});

const answer = (r: ReturnType<typeof race>, key: string) => answersOf(r).find((a) => a.key === key)?.answer;

describe("ordinal", () => {
  it("writes places in words", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  });
});

describe("a race whose stops aren't known", () => {
  it("never says how a lead came, or that nobody stopped", () => {
    const passed = { ...race(20, [car("Ames", 1, 6, laps(20, { 1: 5 })), car("Bell", 2, 1, laps(20, { 10: 6 })), ...others(20, 3, [2, 3, 4, 5])]), stops: false };
    expect(storyOf(passed).line).toBe("In front for good from lap 10, and 1.000 seconds clear at the flag.");
    expect(driveLine(passed, passed.by.Ames, 10)).toBe("Ames took the lead.");
    expect(answer(passed, "how")).toContain("Ames was in front for good from lap 10");
    const led = { ...race(20, [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, laps(20, { 1: 5 }))]), stops: false };
    expect(answer(led, "how")).not.toContain("stop");
    expect(answer({ ...led, stops: true }, "how")).toContain("There was no stop.");
  });
});

describe("a lead that changed while the race was stopped", () => {
  it("isn't called a pass: the laps don't show how it came", () => {
    // Mugello 2020: Bottas led into the stoppage on laps 8 to 10, Hamilton out of it
    const mugello = raceLaps(file(9, 2020));
    expect(storyOf(mugello).line).toBe("In front for good from lap 10, and 4.881 seconds clear at the flag.");
    const answers = answersOf(mugello).map((a) => a.answer).join(" ");
    expect(answers).toContain("Hamilton was in front for good from lap 10");
    expect(answers).not.toContain("past Bottas");
  });

  it("still says who had stopped", () => {
    // Monza 2020: Hamilton led out of the stoppage, then served his penalty in the pits
    expect(storyOf(raceLaps(file(8, 2020))).line).toBe("In front for good from lap 28, when Hamilton stopped, and 0.415 seconds clear at the flag.");
  });
});

describe("storyOf, rule by rule", () => {
  it("1: opens on the winner's climb from sixth or lower, before a close finish", () => {
    const r = race(20, [car("Ames", 1, 6, laps(20, { 1: 5 })), car("Bell", 2, 1, laps(20, { 10: 6 })), ...others(20, 3, [2, 3, 4, 5])]);
    expect(storyOf(r)).toMatchObject({
      view: { kind: "drive", driver: "Ames", from: 0, to: 20 },
      headline: "Ames wins from 6th.",
      line: "Past Bell on lap 10, and 1.000 seconds clear at the flag.",
    });
  });

  it("1: names a start from the pit lane", () => {
    const r = race(20, [car("Ames", 1, 0, laps(20)), car("Bell", 2, 1, laps(20, { 1: 6 })), ...others(20, 3, [2, 3, 4, 5])]);
    expect(storyOf(r).headline).toBe("Ames wins from the pit lane.");
    expect(driveLine(r, r.by.Ames, 0)).toBe("Ames started from the pit lane. Bell started first.");
  });

  it("2: opens on the first two when the lead changed hands between them in the last fifth", () => {
    const r = race(20, [car("Ames", 1, 2, laps(20, { 1: 1 })), car("Bell", 2, 1, laps(20, { 18: 5 }))]);
    expect(storyOf(r)).toMatchObject({
      view: { kind: "gap", drivers: ["Ames", "Bell"], from: 1, to: 20 },
      headline: "Ames wins it on lap 18.",
      line: "Past Bell on lap 18 of 20, and 4.000 seconds clear at the flag.",
    });
  });

  it("3: opens on a finish under two seconds, and says how far back the second car had been", () => {
    const near = race(20, [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, laps(20, { 1: 1.5 }))]);
    expect(storyOf(near)).toMatchObject({ headline: "Ames wins by 1.500 seconds.", line: "From lap 1 to the flag, Bell was never more than 1.5 seconds behind." });
    const far = race(20, [car("Ames", 1, 1, laps(20, { 19: 8 })), car("Bell", 2, 2, laps(20, { 5: 9 }))]);
    expect(storyOf(far).line).toBe("Bell was 9.0 seconds back on lap 5, and right behind at the flag.");
    // The lead changed after the last stops: close all the way from there, or only by the end
    const swapped = (lost: number) => race(20, [car("Ames", 1, 2, laps(20, { 1: 1, 19: lost - 1.5 })), car("Bell", 2, 1, laps(20, { 8: lost + 1 }))]);
    expect(storyOf(swapped(2)).line).toBe("Past Bell on lap 8, with Bell close behind to the flag.");
    expect(storyOf(swapped(6)).line).toBe("Past Bell on lap 8, with Bell right behind at the flag.");
  });

  it("4: opens on another car's climb of twelve places or more to the podium", () => {
    const grid = Array.from({ length: 12 }, (_, i) => i + 2);
    const r = race(20, [car("Ames", 1, 1, laps(20)), car("Bell", 2, 14, laps(20, { 1: 3 })), ...others(20, 3, grid)]);
    expect(storyOf(r)).toMatchObject({
      view: { kind: "drive", driver: "Bell" },
      headline: "Bell, 14th to 2nd.",
      line: "Ames won from pole, 3.000 seconds ahead of Bell.",
    });
  });

  it("5: opens on the winner's race when the winner fell to fourth or lower", () => {
    const r = race(20, [
      car("Ames", 1, 1, laps(20, { 5: 20 })), car("Bell", 2, 2, laps(20, { 1: 1, 12: 25 })),
      car("Cole", 3, 3, laps(20, { 1: 2, 10: 25 })), car("Dunn", 4, 4, laps(20, { 1: 3, 10: 25 })),
    ]);
    expect(storyOf(r)).toMatchObject({ view: { kind: "drive", driver: "Ames" }, headline: "Ames wins from pole.", line: "Past Bell on lap 12, and 6.000 seconds clear at the flag." });
  });

  it("6: opens on the gap when the winner was in charge", () => {
    const r = race(20, [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, laps(20, { 1: 1, 9: 6 }))]);
    expect(storyOf(r)).toMatchObject({
      view: { kind: "gap", drivers: ["Ames", "Bell"], from: 1, to: 20 },
      headline: "Ames leads every lap.",
      line: "All 20 laps from pole, with Bell 7.000 seconds back at the flag.",
    });
  });

  it("says the leader was out, or stopped, only when that car was", () => {
    const out = race(20, [car("Ames", 1, 2, laps(20, { 1: 1 })), car("Cole", 2, 3, laps(20, { 1: 5 })), car("Bell", 3, 1, laps(9), { status: "Retired", raceTime: null })]);
    expect(storyOf(out).line).toBe("In front for good from lap 10, when Bell was out, and 4.000 seconds clear at the flag.");
    const stop = race(20, [car("Ames", 1, 2, laps(20, { 1: 1 })), car("Bell", 2, 1, laps(20, { 9: 20 }), { stops: [{ lap: 9, dur: 20 }], stints: [[1, 9, "S", 0], [10, 20, "H", 0]] })]);
    expect(storyOf(stop).line).toBe("In front for good from lap 9, when Bell stopped, and 19.000 seconds clear at the flag.");
  });

  it("marks a first lead as one, and a lead won back as that", () => {
    const stop = { stops: [{ lap: 10, dur: 20 }] };
    const rest = [car("Cole", 3, 3, laps(20, { 1: 2, 12: 40 })), car("Dunn", 4, 4, laps(20, { 1: 3, 12: 40 }))];
    // Ames falls to fourth on lap 4 and leads once the others have stopped or slowed
    const first = race(20, [car("Ames", 1, 2, laps(20, { 1: 1, 4: 10 })), car("Bell", 2, 1, laps(20, { 12: 40 }), { stops: [{ lap: 12, dur: 20 }] }), ...rest]);
    expect(storyOf(first).marks).toContainEqual({ lap: 12, text: "Into the lead" });
    const back = race(20, [car("Ames", 1, 1, laps(20, { 10: 20 }), stop), car("Bell", 2, 2, laps(20, { 1: 1, 16: 40 }), { stops: [{ lap: 16, dur: 20 }] }), ...rest.map((c) => ({ ...c, laptimes: laps(20, { 1: c.pos, 15: 40 }) }))]);
    expect(storyOf(back).marks).toContainEqual({ lap: 16, text: "Back in front" });
  });

  it("claims no lead for a winner the official result put ahead of the first car home", () => {
    const r = race(20, [car("Ames", 1, 2, laps(20, { 1: 1 })), car("Bell", 2, 1, laps(20), { raceTime: 1805 })]);
    expect(tookLead(r, r.by.Ames)).toBeNull();
    const said = "Bell crossed the line first. The official result puts Ames ahead by 4.000 seconds.";
    expect(storyOf(r).line).toBe(said);
    expect(answer(r, "how")).toBe(`Ames started 2nd and was still 2nd after the first lap. ${said}`);
    expect(answer(r, "beat")).toBe(said);
    expect(answer(r, "close")).toMatch(/^4\.000 seconds in the official result, Ames from Bell\. With five laps to go Bell was still 1\.0 seconds ahead\.$/);
    expect(gapLine(r, r.by.Ames, r.by.Bell, 20)).toBe("Bell crossed the line first. The official result puts Ames ahead by 4.0 seconds.");
  });
});

describe("small races", () => {
  it("takes a race of one lap", () => {
    const r = race(1, [car("Ames", 1, 1, [90]), car("Bell", 2, 2, [93])]);
    // Belgium 2021, stopped for good after a few laps behind the safety car
    expect(storyOf(r)).toMatchObject({ headline: "Ames wins from pole.", line: "Only one lap counted, with Bell 3.000 seconds back." });
    expect(answer(r, "how")).toBe("Ames started on pole and led the one lap that counted. There was no stop. It was 3.000 seconds at the flag.");
    // there are no five laps to go in it
    expect(answer(r, "close")).toBe("3.000 seconds at the flag, Ames from Bell.");
  });

  it("offers no gap when nobody else finished on the lead lap", () => {
    const r = race(20, [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, laps(19, { 1: 100 }), { status: "Lapped" })]);
    expect(storyOf(r)).toMatchObject({ view: { kind: "drive", driver: "Ames" }, line: "All 20 laps from pole." });
    expect(answersOf(r).map((a) => a.key)).toEqual(["how"]);
    expect(driveLine(r, r.by.Bell, 19)).toBe("Bell finished 2nd, 1 lap down.");
  });

  it("takes a race with one car", () => {
    const r = race(6, [car("Ames", 1, 1, laps(6))]);
    expect(answersOf(r).map((a) => a.answer)).toEqual(["Ames started on pole and led all 6 laps. There was no stop."]);
  });
});

describe("answersOf", () => {
  it("doesn't call a stop the last one when tyres could still change under a later red flag", () => {
    const r = race(30, [
      car("Ames", 1, 1, laps(30, { 20: 1500 }), { stops: [{ lap: 10, dur: 20 }, { lap: 19, dur: 1400 }], stints: [[1, 10, "S", 0], [11, 19, "M", 0], [20, 30, "H", 0]] }),
      car("Bell", 2, 2, laps(30, { 1: 3, 20: 1500 }), { stops: [{ lap: 12, dur: 20 }, { lap: 19, dur: 1400 }], stints: [[1, 12, "S", 0], [13, 19, "M", 0], [20, 30, "H", 0]] }),
    ], [{ kind: "red", lap: 19 }]);
    expect(answer(r, "beat")).toBe(
      "Ames last stopped on lap 10, before the red flag, for medium tyres, and was 3.0 seconds ahead of Bell a lap later. " +
        "Bell last stopped on lap 12, before the red flag. Ames led all the way.",
    );
    expect(answer(r, "stopped")).toMatch(/^On lap 19, with a red flag that lasted about 23 minutes\./);
  });

  it("says a closest lap once when it was the last", () => {
    const r = race(20, [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, laps(20, { 1: 5, 20: -3 }))]);
    expect(answer(r, "how")).toBe("Ames started on pole and led all 20 laps. There was no stop. It was 2.000 seconds at the flag.");
  });
});

describe("driveLine", () => {
  it("says what became of cars that didn't start, or didn't finish lap 1", () => {
    const r = race(6, [
      car("Ames", 1, 1, laps(6)), car("Bell", 2, 2, [], { status: "Retired", raceTime: null }),
      car("Cole", 3, 3, [], { status: "Did not start", raceTime: null }),
    ]);
    expect(driveLine(r, r.by.Bell, 3)).toBe("Bell was out on the first lap.");
    expect(driveLine(r, r.by.Cole, 0)).toBe("Cole didn't start.");
  });

  it("words a stoppage nobody logged as what the lap times show", () => {
    const slow = { 1: 1500 };
    const r = race(20, [car("Ames", 1, 1, laps(20, slow)), car("Bell", 2, 2, laps(20, { 1: 1501 }))]);
    expect(r.pauses).toMatchObject([{ kind: "red", inferred: 1 }]);
    expect(answer(r, "stopped")).toBe(
      "Around lap 1, when nearly every car took over ten minutes for a lap. The timing data doesn't say why it was stopped.",
    );
    expect(answersOf(r).map((a) => a.answer).join(" ")).not.toContain("red flag");
  });

  it("tells a start by the official grid, gaps and all, and one from the pit lane as that", () => {
    // Third on the grid's empty: two cars start from the pit lane
    const r = race(20, [car("Ames", 1, 4, laps(20)), car("Bell", 2, 1, laps(20, { 1: 1 })), car("Cole", 3, 0, laps(20, { 1: 2 })), car("Dunn", 4, 2, laps(20, { 1: 3 })), car("Eady", 5, 0, laps(20, { 1: 4 }))]);
    expect(r.by.Ames.places[0]).toBe(3);
    expect(driveLine(r, r.by.Ames, 0)).toBe("Ames started 4th. Bell started first.");
    expect(driveLine(r, r.by.Dunn, 1)).toBe("Down from 2nd to 4th, 3.0 seconds behind Ames.");
    expect(driveLine(r, r.by.Cole, 1)).toBe("From the pit lane to 3rd, 2.0 seconds behind Ames. Ahead of Dunn now.");
    expect(driveLine(r, r.by.Eady, 1)).toBe("From the pit lane to 5th, 4.0 seconds behind Ames.");
  });

  it("says a race that ended under a red flag didn't start again", () => {
    const cars = [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, laps(20, { 1: 1 }))];
    // Stopped a lap after the last one that counts, 20 laps of 90 seconds in
    const r = race(20, cars, [{ kind: "red", lap: 21, t: 1850 }, { kind: "chequered", lap: 20, t: 2400 }]);
    expect(r.pauses).toMatchObject([{ kind: "red", from: 20, to: 20, ended: true }]);
    expect(answer(r, "stopped")).toBe("On lap 21, with a red flag. The race didn't start again after that. The timing data doesn't say why it was stopped.");
  });

  it("says who was faster only when the safety cars are known", () => {
    const cars = [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, Array.from({ length: 20 }, () => 90.5))];
    expect(answer(race(20, cars, [{ kind: "green" }]), "beat")).toContain("Ames was 0.50 seconds a lap faster.");
    expect(answer(race(20, cars), "beat")).not.toContain("faster");
  });

  it("says a car classified without taking the flag was out", () => {
    const r = race(20, [car("Ames", 1, 1, laps(20)), car("Bell", 2, 2, laps(18, { 1: 5 }), { status: "Lapped" })]);
    expect(r.by.Bell.out).toBe(true);
    expect(driveLine(r, r.by.Bell, 20)).toBe("Bell was out after 18 laps.");
  });

  it("gives a lapped car its official finish on its last lap", () => {
    const r = race(6, [car("Ames", 1, 1, laps(6)), car("Bell", 2, 3, laps(4, { 1: 199 }), { status: "Lapped" }), car("Cole", 3, 2, laps(4, { 1: 194 }), { status: "Lapped" })]);
    expect(r.by.Bell.places[4]).toBe(3);
    expect(driveLine(r, r.by.Bell, 4)).toBe("Bell finished 2nd, 2 laps down.");
  });
});

describe("pinned from the 2026 files", () => {
  const stories = (round: number) => storyOf(raceLaps(file(round)));

  it("Monza, Singapore and Abu Dhabi", () => {
    expect(stories(13)).toMatchObject({ view: { kind: "drive", driver: "ANT" }, headline: "Antonelli wins from 19th.", line: "Past Russell on lap 50, and 3.857 seconds clear at the flag." });
    expect(stories(17)).toMatchObject({ view: { kind: "gap", drivers: ["VER", "LEC"] }, headline: "Verstappen leads every lap.", line: "All 62 laps from pole, with Leclerc 7.335 seconds back at the flag." });
    expect(stories(23)).toMatchObject({ view: { kind: "gap", drivers: ["VER", "PIA"] }, headline: "Verstappen wins it on lap 57.", line: "Past Piastri on lap 57 of 58, and 1.672 seconds clear at the flag." });
  });

  it("Barcelona marks Hamilton's first lead as a first", () => {
    expect(stories(7).marks).toContainEqual({ lap: 38, text: "Into the lead" });
  });
});

/** What the file itself says, worked out here from its lap times and never through raceLaps. */
function raw(replay: Replay) {
  const by = new Map(replay.drivers.map((d) => [d.last, d]));
  const clock = new Map(replay.drivers.map((d) => [d.last, d.laptimes.reduce((c, t) => [...c, c[c.length - 1] + t], [0])]));
  const at = (who: string, lap: number) => (lap < (clock.get(who)?.length ?? 0) ? clock.get(who)![lap] : undefined);
  /** Is `a` ahead of `b` after this lap? With the same time to the thousandth, whoever was ahead before still is. */
  const before = (a: string, b: string, lap: number): boolean => {
    if (lap === 0) return (by.get(a)!.grid || Infinity) < (by.get(b)!.grid || Infinity);
    const ms = Math.round(((at(a, lap) ?? Infinity) - at(b, lap)!) * 1000);
    return ms === 0 ? a !== b && before(a, b, lap - 1) : ms < 0;
  };
  const place = (who: string, lap: number) => {
    if (lap === 0) return by.get(who)!.grid || Infinity; // from the pit lane: behind them all
    return at(who, lap) === undefined ? undefined : 1 + replay.drivers.filter((d) => before(d.last, who, lap)).length;
  };
  /** Off the grid, the first car that took part: the one on pole may not have */
  const away = replay.drivers.filter((d) => d.grid && !(["Did not start", "Withdrew"].includes(d.status) && !d.laptimes.length)).reduce((a, b) => (b.grid < a.grid ? b : a));
  const leader = (lap: number) => (lap === 0 ? away : replay.drivers.find((d) => place(d.last, lap) === 1)!).last;
  /** Seconds from `a` back to `b`, by the official times at the flag when both drove every lap */
  const gap = (a: string, b: string, lap: number) => {
    const [x, y] = [by.get(a)!, by.get(b)!];
    if (lap === replay.laps && x.laps === lap && y.laps === lap && x.raceTime != null && y.raceTime != null) return y.raceTime - x.raceTime;
    // A lap time that's an estimate gives no gap to tell from there on
    return guessed(a, lap) || guessed(b, lap) ? NaN : (at(b, lap) ?? NaN) - (at(a, lap) ?? NaN);
  };
  const guessed = (who: string, lap: number) => (replay.checks?.estimatedLaps ?? []).some((e) => e.code === by.get(who)!.code && e.lap <= lap);
  const stopped = (who: string, lap: number) => by.get(who)!.stops.some((s) => s.lap === lap);
  return { by, at, place, leader, gap, guessed, stopped, winner: replay.drivers.find((d) => d.pos === 1)!, second: replay.drivers.find((d) => d.pos === 2)! };
}

const S = "(\\d+\\.\\d+) seconds";
const P = "(\\d+)(?:st|nd|rd|th)";
const TYRE: Record<string, string> = { S: "soft", M: "medium", H: "hard", I: "intermediate", W: "wet", U: "new", T: "new" };

/** Checks one text against the file, sentence by sentence: a sentence of a shape not listed here is a failure too. */
function checker(replay: Replay) {
  const f = raw(replay);
  const n = replay.laps;
  const N = `(${[...f.by.keys()].join("|")})`;
  const near = (said: string, true_: number) => Math.abs(Number(said) - true_) <= 0.5 * 10 ** -(said.split(".")[1]?.length ?? 0) + 1e-6;
  const changed = (who: string, lap: number, tyres: string | undefined) =>
    f.stopped(who, lap) && !through(who, lap) && (!tyres || f.by.get(who)!.stints.some((x) => (x[0] === lap || x[0] === lap + 1) && TYRE[x[2]] === tyres));
  // Every car that finished the lap was in the pit lane on it; one there over 4 seconds longer than the middle one stopped too.
  // One in ten may have no visit, when its next lap was over a minute longer than the middle one's: it was in its garage
  const withField = (lap: number, dur = 0) => {
    const timed = replay.drivers.filter((d) => d.laptimes[lap - 1] !== undefined);
    const afters = timed.map((d) => d.laptimes[lap] ?? 0).filter((t) => t > 0).sort((a, b) => a - b);
    const garage = (afters[Math.floor((afters.length - 1) / 2)] ?? 0) + 60;
    const visit = timed.map((d) => ({ dur: d.stops.find((s) => s.lap === lap && (s.dur ?? 99) <= 60)?.dur ?? 0, stood: (d.laptimes[lap] ?? 0) > garage }));
    const on = visit.filter((v) => v.dur > 0 || !v.stood).map((v) => v.dur);
    if (10 * visit.filter((v) => v.dur > 0).length < 9 * timed.length) return false;
    const sorted = [...on].sort((a, b) => a - b);
    // A new compound on half of them or more: they all stopped for tyres
    const from = (add: number) => replay.drivers.flatMap((d) => d.stops.filter((s) => d.stints.some((x, i) => i > 0 && x[0] === s.lap + add))).length;
    const first = lap + (from(0) > from(1) ? 0 : 1);
    if (2 * replay.drivers.filter((d) => d.stints.some((x, i) => i > 0 && x[0] === first && x[2] !== d.stints[i - 1][2])).length >= on.length) return false;
    return on.length >= 5 && sorted[0] > 0 && dur <= sorted[Math.floor((on.length - 1) / 2)] + 4;
  };
  // Out on tyres as old as the ones it came in on: stop by stop, since a car has one more set of tyres than stops
  const through = (who: string, lap: number) => {
    const { stops, stints } = f.by.get(who)!;
    const i = stops.findIndex((s) => s.lap === lap);
    if (i < 0) return false;
    if (withField(lap, stops[i].dur ?? 99)) return true;
    // Tyres not known: much shorter than the middle one of the race's quick visits
    if (!stints.length) {
      const all = replay.drivers.flatMap((d) => d.stops.map((s) => s.dur ?? 99)).filter((s) => s <= 60).sort((a, b) => a - b);
      return (stops[i].dur ?? 99) < all[Math.floor((all.length - 1) / 2)] - 3;
    }
    // Without that extra set, the one whose first lap is this stop's
    const k = stints.length === stops.length + 1 ? i + 1 : stints.findIndex((x) => x[0] === lap);
    if (k < 1) return false;
    const [a, b] = [stints[k - 1], stints[k]];
    const outBy = b[3] - a[3] - (a[1] - a[0] + 1);
    return a[2] === b[2] && b[3] > 0 && (stops[i].dur ?? 0) <= 60 && (outBy === 0 || (outBy === 1 && a[0] === 1));
  };
  const forGood = (who: string, lap: number) => {
    for (let l = lap; l <= n; l++) if (f.leader(l) !== who) return false;
    return f.place(who, lap - 1) !== 1;
  };
  /** Still driving when the first car home finished: a car can be classified, or disqualified, without having been */
  const home = (who: string) => f.by.get(who)!.laptimes.length > 0 && at_(who) >= Math.min(...[...f.by.values()].filter((d) => d.laptimes.length === n).map((d) => at_(d.last))) - 1e-3;
  const at_ = (who: string) => f.at(who, f.by.get(who)!.laptimes.length)!;
  const redLap = (lap: number) => replay.rc.some((e) => e.kind === "red" && lap >= e.lap! && lap <= e.lap! + 3);
  /** A car took over ten minutes for this lap or the one before (Mugello 2020: Bottas, on lap 9): the race was stopped on it */
  const halted = (lap: number) => replay.drivers.some((d) => d.laptimes.slice(Math.max(0, lap - 2), lap).some((t) => t > 600));
  /** A car laps down waited on a lap of its own, a few before the winner's */
  const stoodWith = (who: string, lap: number) => !replay.rc.length && f.by.get(who)!.laptimes[lap - 1] > 600 && [1, 2, 3, 4, 5].some((n) => f.winner.laptimes[lap - 1 + n] > 600);
  /** With no race control: the winner or the leader took over ten minutes on this lap, or on one beside it (Mugello 2020: Bottas led, a lap later than the rest) */
  const stoodOn = (lap: number) => !replay.rc.length && [lap - 1, lap, lap + 1].some((l) => l >= 1 && l <= n && (f.winner.laptimes[l - 1] > 600 || f.by.get(f.leader(l))!.laptimes[l - 1] > 600));
  /** With no race control: how long the cars' waits around this lap were, in minutes, the middle one */
  const wait = (lap: number) => {
    const stood = replay.drivers.flatMap((d) => d.stops.filter((s) => Math.abs(s.lap - lap) <= 3 && s.dur! > 300).map((s) => s.dur!)).sort((a, b) => a - b);
    return stood[Math.floor((stood.length - 1) / 2)] / 60;
  };
  /** Whether a car gave its place away like that; a lap the whole field came through the pit lane on cost it none */
  const lost = (who: string, lap: number, how: string) => (how === "was out" ? f.by.get(who)!.laptimes.length < lap : how === "went through the pit lane" ? [lap, lap - 1].some((l) => through(who, l) && !withField(l)) : [lap, lap - 1].some((l) => f.stopped(who, l) && !(through(who, l) && withField(l))));
  const W = f.winner.last;
  const onlyUnderRed = (who: string) => {
    const { stops, stints } = f.by.get(who)!;
    return stops.length > 0 && stops.every((s) => redLap(s.lap)) && new Set(stints.map((x) => x[2])).size > 1;
  };
  const slow = (lap: number, who: string) => f.stopped(who, lap) || f.stopped(who, lap - 1);

  /** [shape, check]: `who` and `lap` are whose line it is, where the text has them */
  const rules: [string, (m: string[], who: string, lap: number) => boolean][] = [
    [`${N} started from the pit lane`, ([a]) => f.by.get(a)!.grid === 0 && f.by.get(a)!.status !== "Withdrew"],
    [`${N} started first`, ([a]) => f.leader(0) === a],
    [`${N} started ${P}, first of the cars that took part`, ([a, p]) => f.leader(0) === a && f.by.get(a)!.grid === +p && +p > 1],
    [`${N} started ${P}`, ([a, p]) => f.by.get(a)!.grid === +p],
    [`${N} didn't start`, ([a]) => ["Did not start", "Withdrew"].includes(f.by.get(a)!.status) && !f.by.get(a)!.laptimes.length],
    [`${N} was disqualified after (\\d+) laps?`, ([a, l]) => f.by.get(a)!.status === "Disqualified" && f.by.get(a)!.laptimes.length === +l && !home(a)],
    [`${N} crossed the line first and was disqualified`, ([a]) => f.leader(n) === a && f.by.get(a)!.status === "Disqualified"],
    [`${N} won by ${S} from ${N}`, ([a, g, b]) => a === W && b === f.second.last && near(g, f.gap(W, b, n))],
    [`${N} was out after (\\d+) laps?`, ([a, l]) => f.by.get(a)!.status !== "Disqualified" && f.by.get(a)!.laptimes.length === +l && !home(a)],
    [`${N} crossed the line ${P} and was disqualified`, ([a, p]) => f.by.get(a)!.status === "Disqualified" && f.place(a, f.by.get(a)!.laptimes.length) === +p && home(a)],
    [`${N} was out on the first lap`, ([a]) => !["Did not start", "Withdrew", "Disqualified", "Finished", "Lapped"].includes(f.by.get(a)!.status) && f.by.get(a)!.laptimes.length === 0],
    [`The race was stopped for about (\\d+) minutes`, ([m], who, lap) => (redLap(lap) || who.split("/").some((x) => f.by.get(x)!.laptimes[lap - 1] > 300)) && f.by.get(W)!.stops.some((s) => Math.abs((s.dur ?? 0) / 60 - +m) < 1)],
    [`The race was stopped around this lap(?:, for about (\\d+) minutes)?`, ([m], who, lap) => (stoodOn(lap) || who.split("/").every((c) => stoodWith(c, lap))) && (!m || Math.abs(wait(lap) - +m) < 1.5)],
    [`Around laps? ([\\d, and]+), when nearly every car took over ten minutes for a lap`, ([v]) => v.split(/, | and /).every((l) => stoodOn(+l))],
    [`(Twice|\\d+ times), when nearly every car took over ten minutes for a lap: around laps ([\\d, and]+)`, ([times, v]) => {
      const told = v.split(/, | and /);
      return times === (told.length === 2 ? "Twice" : `${told.length} times`) && told.every((l) => stoodOn(+l)) && f.winner.laptimes.filter((s) => s > 600).length === told.length;
    }],
    [`From the pit lane to ${P}(?:, ${S} behind ${N})?`, ([p, g, b], who, lap) => lap === 1 && f.by.get(who)!.grid === 0 && f.place(who, 1) === +p && (!g || (f.leader(1) === b && near(g, f.gap(b, who, 1))))],
    [`${N} finished ${P}(?:, (\\d+) laps? down)?`, ([a, p, d]) => f.by.get(a)!.pos === +p && n - f.by.get(a)!.laptimes.length === +(d ?? 0) && home(a)],
    [`${N} won by ${S}`, ([a, g]) => a === W && near(g, f.gap(W, f.second.last, n))],
    [`${N} went through the pit lane (on the same tyres|quicker than a stop takes|with the whole field)(?: and was ${P} at the line)?`, ([a, how, p], _, lap) => how === (withField(lap) ? "with the whole field" : f.by.get(a)!.stints.length ? "on the same tyres" : "quicker than a stop takes") && through(a, lap) && (!p || f.place(a, lap) === +p)],
    [`${N} stopped(?: for (\\w+) tyres)? and was ${P} at the line`, ([a, t, p], _, lap) => changed(a, lap, t) && f.place(a, lap) === +p],
    [`${N} stopped(?: for (\\w+) tyres)?`, ([a, t], _, lap) => changed(a, lap, t)],
    [`${N} took the lead from ${N}`, ([a, b], _, lap) => f.leader(lap) === a && f.leader(lap - 1) === b && !lost(b, lap, "was out") && !lost(b, lap, "stopped")],
    [`${N} took the lead when ${N} (was out|stopped|went through the pit lane)`, ([a, b, how], _, lap) => f.leader(lap) === a && f.leader(lap - 1) === b && lost(b, lap, how)],
    [`${N} was ahead of ${N}`, ([a, b], _, lap) => f.place(a, lap)! < f.place(b, lap)! && (f.guessed(a, lap) || f.guessed(b, lap))],
    [`${N} led(?:, ${S} ahead of ${N})?`, ([a, g, b], _, lap) => f.leader(lap) === a && (!g || (f.place(b, lap) === 2 && near(g, f.gap(a, b, lap))))],
    [`(Up|Down) from ${P} to ${P}(?:, ${S} behind ${N})?`, ([d, p, q, g, b], who, lap) => (d === "Up" ? +q < +p : +q > +p) && f.place(who, lap - 1) === +p && f.place(who, lap) === +q && (!g || (f.leader(lap) === b && near(g, f.gap(b, who, lap))))],
    [`Ahead of (.+) now`, ([v], who, lap) => v.split(/, | and /).every((b) => f.place(b, lap - 1)! < f.place(who, lap - 1)! && f.place(b, lap)! > f.place(who, lap)!)],
    [`${N} was ${P}(?:, ${S} behind ${N})?`, ([a, p, g, b], _, lap) => f.place(a, lap) === +p && (!g || (f.leader(lap) === b && near(g, f.gap(b, a, lap))))],
    [`The (virtual )?safety car was out`, ([v], _, lap) => replay.rc.some((e) => e.kind === (v ? "vsc" : "sc") && e.lap! <= lap && !replay.rc.some((x) => x.t > e.t && x.lap! < lap && [v ? "vsc_end" : "sc_end", "red"].includes(x.kind)))],
    [`${N} was ${S} ahead at the line`, ([a, g], who, lap) => near(g, f.gap(a, who.split("/").find((x) => x !== a)!, lap))],
    [`${N} was ${S} ahead of ${N}`, ([a, g, b], _, lap) => near(g, f.gap(a, b, lap))],
    [`${N} went ahead of ${N}, by ${S}`, ([a, b, g], _, lap) => f.place(a, lap - 1)! > f.place(b, lap - 1)! && f.place(a, lap)! < f.place(b, lap)! && near(g, f.gap(a, b, lap))],
    [`${N} crossed the line first`, ([a], who) => f.place(a, n)! < f.place(who.split("/").find((x) => x !== a)!, n)!],
    [`The official result puts ${N} ahead by ${S}`, ([a, g], who) => near(g, f.gap(a, who.split("/").find((x) => x !== a) ?? f.second.last, n))],
    // the words on the picture
    [`Past ${N}`, ([b], who, lap) => f.leader(lap) === who && f.leader(lap - 1) === b],
    [`(Back in front|Into the lead|First lead)`, ([t], who, lap) => f.leader(lap) === who && (t === "Back in front") === Array.from({ length: lap }, (_, i) => f.leader(i)).includes(who)],
    [`${P} after the stop`, ([p], who, lap) => f.place(who, lap) === +p && [0, 1, 2].some((i) => f.stopped(who, lap - i))],
    [`Up to ${P}`, ([p], who, lap) => f.place(who, lap) === +p && Array.from({ length: lap }, (_, i) => f.place(who, i)!).every((x) => x > +p)],
    [`Into the top ten`, (_, who, lap) => f.place(who, lap)! <= 10 && Array.from({ length: lap }, (_, i) => f.place(who, i)!).every((x) => x > 10)],
    // the story and the answers
    [`(?:In front|${N} was in front) for good from lap (\\d+)(?:, (?:and|then) ${S} clear at the flag)?`, ([a, l, g]) => (!a || a === W) && forGood(W, +l) && halted(+l) && (!g || near(g, f.gap(W, f.second.last, n)))],
    [`(?:Past|${N} went past) ${N} on lap (\\d+)(?: of ${n})?(?:, (?:and|then) ${S} clear at the flag)?`, ([a, b, l, g]) => (!a || a === W) && !halted(+l) && forGood(W, +l) && f.leader(+l - 1) === b && !lost(b, +l, "was out") && !lost(b, +l, "stopped") && (!g || near(g, f.gap(W, f.second.last, n)))],
    [`(?:In|${N} was in) front for good from lap (\\d+)(?: of ${n})?, when ${N} (stopped|was out|went through the pit lane)(?:, (?:and|then) ${S} clear at the flag)?`, ([a, l, b, how, g]) => (!a || a === W) && forGood(W, +l) && f.leader(+l - 1) === b && lost(b, +l, how) && (!g || near(g, f.gap(W, f.second.last, n)))],
    [`Past ${N} on lap (\\d+), with ${N} close behind to the flag`, ([a, l, b]) => forGood(W, +l) && f.leader(+l - 1) === a && f.second.last === b && Array.from({ length: n - +l + 1 }, (_, i) => f.gap(W, b, +l + i)).every((g) => g >= 0 && g < 5)],
    [`All ${n} laps from (?:pole|${P}), with ${N} ${S} back at the flag`, ([p, b, g]) => f.winner.grid === +(p ?? 1) && f.second.last === b && near(g, f.gap(W, b, n)) && Array.from({ length: n }, (_, i) => f.leader(i + 1)).every((x) => x === W)],
    [`From lap (\\d+) to the flag, ${N} was never more than ${S} behind`, ([l, b, g]) => { const all = Array.from({ length: n - +l + 1 }, (_, i) => f.gap(W, b, +l + i)); return all.every((x) => x >= 0 && x <= +g) && Math.max(...all) > +g - 0.11; }],
    [`Past ${N} on lap (\\d+), with ${N} right behind at the flag`, ([a, l, b]) => forGood(W, +l) && f.leader(+l - 1) === a && f.second.last === b && f.gap(W, b, n) < 2],
    [`${N} was ${S} back on lap (\\d+), and right behind at the flag`, ([b, g, l]) => near(g, f.gap(W, b, +l)) && f.gap(W, b, n) < 2],
    [`${N} won from (?:pole|${P}), ${S} ahead of ${N}`, ([a, p, g, b]) => a === W && f.winner.grid === +(p ?? 1) && near(g, f.gap(W, b, n))],
    [`${N} wins from (?:pole|${P})`, ([a, p]) => a === W && f.winner.grid === +(p ?? 1)],
    [`${N} wins it on lap (\\d+)`, ([a, l]) => a === W && forGood(W, +l)],
    [`${N} wins by ${S}`, ([a, g]) => a === W && near(g, f.gap(W, f.second.last, n))],
    [`${N} leads every lap`, ([a]) => Array.from({ length: n }, (_, i) => f.leader(i + 1)).every((x) => x === a)],
    [`${N}, ${P} to ${P}`, ([a, p, q]) => f.by.get(a)!.grid === +p && f.by.get(a)!.pos === +q],
    [`${N} started (?:on pole|${P}) and led the one lap that counted`, ([a, p]) => n === 1 && f.by.get(a)!.grid === +(p ?? 1) && f.leader(1) === a],
    [`Only one lap counted, with ${N} ${S} back`, ([b, g]) => n === 1 && b === f.second.last && near(g, f.gap(W, b, 1))],
    [`${N} started (?:on pole|${P}) and led all ${n} laps`, ([a, p]) => f.by.get(a)!.grid === +(p ?? 1) && Array.from({ length: n + 1 }, (_, i) => f.leader(i)).every((x) => x === a)],
    [`${N} started from the pit lane and was ${P} after the first lap`, ([a, q]) => f.by.get(a)!.grid === 0 && f.place(a, 1) === +q],
    [`${N} started (?:on pole|${P}) and was (still )?${P} after the first lap`, ([a, p, still, q]) => f.by.get(a)!.grid === +(p ?? 1) && f.place(a, 1) === +q && !!still === (+(p ?? 1) === +q)],
    [`The (?:only stop was|stops were) on laps? ([\\d, and]+), without losing the lead`, ([v]) => v.split(/, | and /).every((l) => f.stopped(W, +l) && f.leader(+l) === W) && v.split(/, | and /).length === f.winner.stops.filter((s) => s.dur! < 600 && !through(W, s.lap)).length],
    [`${N} was closest on lap (\\d+), ${S} back`, ([b, l, g]) => near(g, f.gap(W, b, +l)) && Array.from({ length: n }, (_, i) => i + 1).every((x) => redLap(x) || f.gap(W, b, x) >= f.gap(W, b, +l) - 1e-6)],
    [`It was ${S} at the flag`, ([g]) => near(g, f.gap(W, f.second.last, n))],
    [`By lap (\\d+) it was ${P}`, ([l, p], who) => f.place(who, +l) === +p],
    [`The first lead came on lap (\\d+)`, ([l], who) => f.leader(+l) === who && Array.from({ length: +l - 1 }, (_, i) => f.leader(i + 1)).every((x) => x !== who)],
    [`The stop on lap (\\d+) cost places, down to ${P}`, ([l, p], who) => f.stopped(who, +l) && f.place(who, +l - 1)! < +p && [0, 1, 2].some((i) => f.place(who, +l + i) === +p)],
    [`The best place on the way was ${P}, on lap (\\d+)`, ([p, l], who) => f.place(who, +l) === +p && f.by.get(who)!.laptimes.every((_, i) => f.place(who, i + 1)! >= +p)],
    [`The finish was ${P}`, ([p], who) => f.by.get(who)!.pos === +p],
    [`Both last stopped on lap (\\d+)(, before (?:the red flag|the race was stopped))?(?:, and ${N} was ${S} (ahead of|behind) ${N} a lap later)?`, ([l, red, a, g, how, b]) => [W, f.second.last].every((x) => isLast(x, +l, !!red)) && (!a || near(g, how === "behind" ? f.gap(b, a, +l + 1) : f.gap(a, b, +l + 1)))],
    [`${N} last stopped on lap (\\d+)(, before (?:the red flag|the race was stopped))?(?:, for (\\w+) tyres)?(?:, and was ${S} (ahead of|behind) ${N} a lap later)?`, ([a, l, red, t, g, how, b]) => isLast(a, +l, !!red) && changed(a, +l, t) && (!g || near(g, how === "behind" ? f.gap(b, a, +l + 1) : f.gap(a, b, +l + 1)))],
    [`${N} changed tyres only under the red flag`, ([a]) => onlyUnderRed(a)],
    [`The tyres were changed only under the red flag`, () => onlyUnderRed(W)],
    [`There was no stop`, () => f.winner.stops.length === 0],
    [`${N} didn't stop`, ([a]) => f.by.get(a)!.stops.length === 0],
    [`From lap (\\d+) to lap (\\d+), ${N} was ${S} a lap faster`, ([l, m, a, g]) => {
      if (!replay.rc.length) return false;
      const b = a === W ? f.second.last : W;
      const clean = Array.from({ length: +m - +l + 1 }, (_, i) => +l + i).filter((x) => !slow(x, a) && !slow(x, b) && !paused(x));
      return near(g, sum(clean.map((x) => f.by.get(b)!.laptimes[x - 1] - f.by.get(a)!.laptimes[x - 1])) / clean.length);
    }],
    [`${N} led all the way`, ([a]) => a === W && Array.from({ length: n + 1 }, (_, i) => f.leader(i)).every((x) => x === W)],
    [`On lap (\\d+), with a red flag that lasted about (\\d+) minutes`, ([l, m]) => replay.rc.find((e) => e.kind === "red")!.lap === +l && Math.abs(f.winner.stops.find((s) => s.dur! > 600)!.dur! / 60 - +m) < 1],
    [`(Twice|\\d+ times), each with a red flag: (.+)`, ([times, v]) => {
      const told = [...v.matchAll(/on lap (\d+) for about (\d+) minutes/g)].map((m) => [+m[1], +m[2]]);
      const reds = replay.rc.filter((e) => e.kind === "red" && e.t >= 0 && e.t < f.at(f.leader(n), n)!);
      const waits = f.winner.stops.filter((s) => s.dur! > 300);
      return told.length === reds.length && times === (reds.length === 2 ? "Twice" : `${reds.length} times`) && told.every(([l, m], i) => reds[i].lap === l && Math.abs(waits[i].dur! / 60 - m) < 1.5);
    }],
    [`(.+) (?:was|were) already out`, ([v]) => v.split(/, | and /).every((x) => f.by.get(x)!.laptimes.length < replay.rc.find((e) => e.kind === "red")!.lap!)],
    [`The race didn't start again after that`, () => replay.rc.findLast((e) => e.kind === "red")!.t > Math.min(...[...f.by.values()].filter((d) => d.laptimes.length === n).map((d) => at_(d.last)))],
    [`Everyone still running could change tyres while they waited|The timing data doesn't say why it was stopped`, () => true],
    [`${N}, up (\\d+) places`, ([a, k]) => {
      // From the pit lane: the last of the cars there were, or level with another that started there
      const from = (d: ReplayDriver) => d.grid || replay.drivers.length - replay.drivers.filter((o) => !o.grid && o.pos > d.pos && !o.laptimes.length).length;
      const gain = (d: ReplayDriver) => from(d) - d.pos;
      const pits = replay.drivers.filter((d) => !d.grid).length;
      return +k <= gain(f.by.get(a)!) && +k > gain(f.by.get(a)!) - Math.max(1, f.by.get(a)!.grid ? 1 : pits) && replay.drivers.every((d) => !["Finished", "Lapped"].includes(d.status) || !d.grid || gain(d) <= +k);
    }],
    [`${S} in the official result, ${N} from ${N}`, ([g, a, b]) => a === W && b === f.second.last && f.leader(n) !== W && near(g, f.gap(a, b, n))],
    [`${S} at the flag, ${N} from ${N}`, ([g, a, b]) => a === W && b === f.second.last && near(g, f.gap(a, b, n))],
    [`With five laps to go the gap was ${S}`, ([g]) => near(g, f.gap(W, f.second.last, n - 5))],
    [`With five laps to go ${N} was still ${S} ahead`, ([b, g]) => near(g, f.gap(b, W, n - 5))],
  ];
  /** Lap spans of the safety cars and the red flag, straight from race control's messages */
  function paused(lap: number) {
    // The red flag's own lap, and the slow ones after it until the field is back at speed
    const usual = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
    const times = replay.drivers.flatMap((d) => d.laptimes[lap - 1] ?? []);
    if (replay.rc.some((e) => e.kind === "red" && e.t >= 0 && e.lap === lap) || (redLap(lap) && usual(times) > 1.3 * usual(replay.drivers.flatMap((d) => d.laptimes)))) return true;
    return replay.rc.some((e) => (e.kind === "sc" || e.kind === "vsc") && e.lap! <= lap && (replay.rc.find((x) => x.t > e.t && [`${e.kind}_end`, "red", ...(e.kind === "vsc" ? ["sc"] : [])].includes(x.kind))?.lap ?? n) >= lap);
  }
  function isLast(who: string, lap: number, beforeRed: boolean) {
    const later = f.by.get(who)!.stops.filter((s) => s.lap > lap);
    const waited = (l: number) => !replay.rc.length && f.by.get(who)!.laptimes.slice(l - 1, l + 1).some((s) => s > 600);
    return f.stopped(who, lap) && later.every((s) => redLap(s.lap) || stoodOn(s.lap) || waited(s.lap) || through(who, s.lap)) && beforeRed === (replay.rc.length ? replay.rc.some((e) => e.kind === "red" && e.lap! >= lap) : f.winner.laptimes.some((s, i) => s > 600 && i + 1 >= lap));
  }
  const shapes = rules.map(([shape, ok]) => [new RegExp(`^(?:${shape})$`, "u"), ok] as const);

  return (text: string, who = "", lap = 0): string[] =>
    text.split(/(?<=[^\d])\.(?: |$)|(?<=\d)\.(?: |$)/).filter(Boolean).flatMap((part) => {
      const tries = shapes.flatMap(([re, ok]) => {
        const m = part.match(re);
        return m ? [ok(m.slice(1), who, lap)] : [];
      });
      if (tries.some(Boolean)) return [];
      return [`round ${replay.round}, lap ${lap}, ${who}: ${tries.length ? "false" : "unknown"}: ${part}`];
    });
}

describe("every sentence about every race with a lap file", () => {
  const BAD = /undefined|NaN|null|--|-0\.0|Infinity|\b(he|she|his|her|him)\b| {2}|\.\./;

  it.each(RACES)("%i, round %i holds up against the file's own lap times", (season, round) => {
    const replay = file(round, season);
    const r = raceLaps(replay);
    const check = checker(replay);
    const wrong: string[] = [];
    const look = (text: string, who = "", lap = 0) => {
      if (BAD.test(text)) wrong.push(`round ${round}, lap ${lap}: ${text}`);
      wrong.push(...check(text, who, lap));
    };
    const story = storyOf(r);
    const answers = answersOf(r);
    look(story.headline, r.cars[0].last);
    look(story.line, r.cars[0].last);
    for (const a of answers) {
      expect(a.question).not.toMatch(BAD);
      look(a.answer, a.view.kind === "drive" ? r.by[a.view.driver].last : r.cars[0].last);
    }
    for (const { view } of [story, ...answers]) {
      const drivers = view.kind === "drive" ? [view.driver] : view.drivers;
      expect(view.from).toBeGreaterThanOrEqual(view.kind === "drive" ? 0 : 1);
      expect(view.from).toBeLessThan(view.to);
      for (const d of drivers) expect(view.to).toBeLessThanOrEqual(r.by[d].laps);
    }
    if (story.view.kind === "drive") for (const m of story.marks) look(m.text, r.by[story.view.driver].last, m.lap);
    for (const c of r.cars) for (let lap = 0; lap <= r.laps; lap++) look(driveLine(r, c, lap), c.last, Math.min(lap, c.laps));
    for (const [i, j] of [[0, 1], [0, 2], [1, 2], [3, 4], [6, 7], [9, 10], [4, 14]]) {
      const [a, b] = [r.cars[i], r.cars[j]];
      for (let lap = 1; lap <= Math.min(a.laps, b.laps); lap++) look(gapLine(r, a, b, lap), `${a.last}/${b.last}`, lap);
    }
    expect(wrong).toEqual([]);
  });
});
