import { describe, expect, it } from "vitest";
import {
  formatGap,
  formatLapTime,
  formatLapsDown,
  formatPitDuration,
  formatPoints,
  formatRaceDate,
  formatRaceTime,
  isClassified,
  pointsDecimals,
  raceDay,
  stripMarkdown,
  unclassifiedLabel,
} from "@/lib/format";

describe("formatLapTime", () => {
  it("shows minutes, seconds and thousandths", () => {
    expect(formatLapTime(83456)).toBe("1:23.456");
    expect(formatLapTime(5723504)).toBe("95:23.504"); // a race time: minutes past 60 stay minutes
  });

  it("pads seconds under ten", () => {
    expect(formatLapTime(65004)).toBe("1:05.004");
  });

  it("shows seconds alone under a minute", () => {
    expect(formatLapTime(59999)).toBe("59.999");
  });

  it("rounds to the thousandth before splitting minutes from seconds", () => {
    // OpenF1's lap durations carry more than three decimals: 59.9996 s is a minute, and 119.9997 s two
    expect(formatLapTime(59999.6)).toBe("1:00.000");
    expect(formatLapTime(119999.7)).toBe("2:00.000");
    expect(formatLapTime(83456.4)).toBe("1:23.456");
  });

  it("shows a dash for no time", () => {
    expect(formatLapTime(null)).toBe("—");
    expect(formatLapTime(undefined)).toBe("—");
    expect(formatLapTime(0)).toBe("—");
  });
});

describe("formatRaceTime", () => {
  it("shows hours, minutes, seconds and thousandths from an hour", () => {
    expect(formatRaceTime(5723504)).toBe("1:35:23.504");
    expect(formatRaceTime(3600000)).toBe("1:00:00.000");
    expect(formatRaceTime(7261123)).toBe("2:01:01.123");
    expect(formatRaceTime(3665004)).toBe("1:01:05.004");
  });

  it("shows a time under an hour as a lap time", () => {
    expect(formatRaceTime(3599999)).toBe("59:59.999");
    expect(formatRaceTime(83456)).toBe("1:23.456");
  });

  it("rounds to the thousandth before splitting off hours", () => {
    expect(formatRaceTime(3599999.6)).toBe("1:00:00.000");
    expect(formatRaceTime(5723504.4)).toBe("1:35:23.504");
  });

  it("shows a dash for no time", () => {
    expect(formatRaceTime(null)).toBe("—");
    expect(formatRaceTime(undefined)).toBe("—");
    expect(formatRaceTime(0)).toBe("—");
  });
});

describe("formatGap", () => {
  it("shows a finisher's gap to the winner", () => {
    expect(formatGap(5730000, 5723504, "Finished")).toBe("+6.496s");
  });

  it("shows the status for a car that didn't finish on the lead lap", () => {
    expect(formatGap(null, 5723504, "Retired")).toBe("Retired");
  });

  it("shows the winner's own time, with its hours", () => {
    expect(formatGap(5723504, 5723504, "Finished")).toBe("1:35:23.504");
  });
});

describe("formatLapsDown", () => {
  it("counts the laps behind the winner", () => {
    expect(formatLapsDown(70, 71)).toBe("+1 Lap");
    expect(formatLapsDown(68, 71)).toBe("+3 Laps");
  });

  it("shows a dash on the lead lap or with no data", () => {
    expect(formatLapsDown(71, 71)).toBe("—");
    expect(formatLapsDown(null, 71)).toBe("—");
  });
});

describe("formatPitDuration", () => {
  it("shows tenths of a second", () => {
    expect(formatPitDuration(22449)).toBe("22.4s");
    expect(formatPitDuration(null)).toBe("—");
  });
});

describe("formatPoints", () => {
  it("shows whole points as they are", () => {
    expect(formatPoints(25)).toBe("25");
    expect(formatPoints(0)).toBe("0");
    expect(formatPoints(506)).toBe("506");
  });

  it("keeps a half point instead of rounding it away", () => {
    expect(formatPoints(12.5)).toBe("12.5");
    expect(formatPoints(4639.5)).toBe("4639.5");
  });

  it("shows a shared point to the hundredth", () => {
    expect(formatPoints(1 / 7)).toBe("0.14");
    expect(formatPoints(8 / 3)).toBe("2.67");
  });

  it("hides float noise from a sum", () => {
    expect(formatPoints(0.1 + 0.2)).toBe("0.3");
    expect(formatPoints(25.000000001)).toBe("25");
  });
});

describe("pointsDecimals", () => {
  it("gives the counter the same places as formatPoints", () => {
    expect(pointsDecimals(371)).toBe(0);
    expect(pointsDecimals(12.5)).toBe(1);
    expect(pointsDecimals(1 / 7)).toBe(2);
  });
});

describe("stripMarkdown", () => {
  it("removes the decoration and keeps the words and numbered lists", () => {
    expect(stripMarkdown("## Pace\n**Norris** led *by far* today.\n1. `SOFT`\n- done")).toBe(
      "Pace\nNorris led by far today.\n1. SOFT\ndone",
    );
  });

  it("leaves a star inside a word alone", () => {
    expect(stripMarkdown("2*3*4 laps")).toBe("2*3*4 laps");
    expect(stripMarkdown("driver_ref_x and race_id")).toBe("driver_ref_x and race_id");
    // stars with spaces inside them aren't italics
    expect(stripMarkdown("2 * 3 * 4 = 24")).toBe("2 * 3 * 4 = 24");
  });

  it("removes italics that end before punctuation", () => {
    expect(stripMarkdown("It was *close*. Then *very* close, and _tense_!")).toBe(
      "It was close. Then very close, and tense!",
    );
    expect(stripMarkdown("Was it *fast*? (*Very*.)")).toBe("Was it fast? (Very.)");
  });

  it("removes italics that follow each other", () => {
    expect(stripMarkdown("*soft* *medium* *hard*")).toBe("soft medium hard");
  });
});

describe("isClassified", () => {
  it("is true for a finishing place and false for a letter or nothing", () => {
    expect(isClassified("1")).toBe(true);
    expect(isClassified("21")).toBe(true);
    expect(isClassified("R")).toBe(false);
    expect(isClassified("W")).toBe(false);
    expect(isClassified("")).toBe(false);
    expect(isClassified(null)).toBe(false);
    expect(isClassified(undefined)).toBe(false);
  });
});

describe("unclassifiedLabel", () => {
  it("names each kind of result with no finishing place", () => {
    expect(unclassifiedLabel("R")).toBe("DNF");
    expect(unclassifiedLabel("W")).toBe("DNS");
    expect(unclassifiedLabel("D")).toBe("DSQ");
    expect(unclassifiedLabel("E")).toBe("DSQ");
    expect(unclassifiedLabel("N")).toBe("NC");
    expect(unclassifiedLabel("F")).toBe("DNQ");
  });

  it("reads DNF for anything else", () => {
    expect(unclassifiedLabel("X")).toBe("DNF");
    expect(unclassifiedLabel(null)).toBe("DNF");
    expect(unclassifiedLabel(undefined)).toBe("DNF");
  });

  it("never reads a property every object has", () => {
    expect(unclassifiedLabel("__proto__")).toBe("DNF");
    expect(unclassifiedLabel("constructor")).toBe("DNF");
    expect(unclassifiedLabel("toString")).toBe("DNF");
  });
});

describe("raceDay", () => {
  it("shows the day at the circuit when the API gives it", () => {
    // Las Vegas 2026: Saturday night local, Sunday in UTC
    expect(raceDay({ date: "2026-11-22", local_date: "2026-11-21" })).toBe("2026-11-21");
  });

  it("falls back to the stored date", () => {
    expect(raceDay({ date: "2026-11-29" })).toBe("2026-11-29");
    expect(raceDay({ date: "2026-11-29", local_date: null })).toBe("2026-11-29");
    expect(raceDay({ date: null, local_date: null })).toBeNull();
  });
});

describe("formatRaceDate", () => {
  it("gives every month three letters, September included", () => {
    expect(formatRaceDate("2026-09-06")).toBe("06 Sep");
    expect(formatRaceDate("2026-03-08")).toBe("08 Mar");
    expect(formatRaceDate("2026-12-06")).toBe("06 Dec");
  });

  it("adds the year when asked", () => {
    expect(formatRaceDate("2026-09-06", true)).toBe("06 Sep 2026");
  });

  it("keeps the API's day whatever the reader's time zone", () => {
    // parsing "2026-01-01" as a Date is midnight UTC, the evening before in the Americas
    expect(formatRaceDate("2026-01-01")).toBe("01 Jan");
  });

  it("shows a dash for a missing or malformed date", () => {
    expect(formatRaceDate(null)).toBe("\u2014");
    expect(formatRaceDate("")).toBe("\u2014");
    expect(formatRaceDate("2026-13-01")).toBe("\u2014");
    expect(formatRaceDate("6 Sep 2026")).toBe("\u2014");
  });

  it("shows a dash for a day the month doesn't have", () => {
    expect(formatRaceDate("2026-02-31")).toBe("\u2014");
    expect(formatRaceDate("2026-09-00")).toBe("\u2014");
    expect(formatRaceDate("2026-02-29")).toBe("\u2014");
    expect(formatRaceDate("2028-02-29")).toBe("29 Feb"); // a leap year
    expect(formatRaceDate("2026-04-30")).toBe("30 Apr");
  });
});
