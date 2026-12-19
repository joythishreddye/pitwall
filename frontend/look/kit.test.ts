import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_MOMENTS, isOutside, momentsFrom, runName, runOf, shotsDir } from "./kit";

describe("runName", () => {
  it("names a run for its start in UTC, to the second, with no character a folder name can't hold", () => {
    expect(runName(new Date("2026-12-19T22:05:03.120Z"))).toBe("2026-12-19T22-05-03Z");
    expect(runName(new Date("2026-12-19T17:05:03-05:00"))).toBe("2026-12-19T22-05-03Z");
  });

  it("sorts runs by when they started, so the newest folder is the latest look", () => {
    const [late, early, mid] = ["2026-12-19T10:00:00Z", "2026-12-18T23:59:59Z", "2026-12-19T09:59:59Z"].map((t) =>
      runName(new Date(t)),
    );
    expect([late, early, mid].sort()).toEqual([early, mid, late]);
  });
});

describe("shotsDir", () => {
  const out = path.join("/tmp", "look-shots");

  it("puts a run's shots in a folder of its own, one per window size", () => {
    expect(shotsDir(out, "2026-12-19T22-05-03Z", "w1910")).toBe(path.join(out, "2026-12-19T22-05-03Z", "w1910"));
  });

  it("never puts a new run's shots beside an earlier run's, even one second earlier", () => {
    const earlier = shotsDir(out, runName(new Date("2026-12-19T22:05:03Z")), "w1910");
    const later = shotsDir(out, runName(new Date("2026-12-19T22:05:04Z")), "w1910");
    expect(later).not.toBe(earlier);
    expect(path.dirname(later)).not.toBe(path.dirname(earlier));
  });
});

describe("runOf", () => {
  it("takes the run's name from LOOK_RUN, which global setup sets once for the whole run", () => {
    expect(runOf("2026-12-19T22-05-03Z", "fallback")).toBe("2026-12-19T22-05-03Z");
    expect(runOf(" 2026-12-19T22-05-03Z ", "fallback")).toBe("2026-12-19T22-05-03Z");
  });

  it("falls back when LOOK_RUN is unset or blank", () => {
    expect(runOf(undefined, "fallback")).toBe("fallback");
    expect(runOf("", "fallback")).toBe("fallback");
    expect(runOf("  ", "fallback")).toBe("fallback");
  });
});

describe("momentsFrom", () => {
  it("gives the default moments when LOOK_AT is unset or empty", () => {
    expect(momentsFrom(undefined)).toEqual(DEFAULT_MOMENTS);
    expect(momentsFrom("")).toEqual(DEFAULT_MOMENTS);
    expect(momentsFrom(" , ")).toEqual(DEFAULT_MOMENTS);
  });

  it("gives the default moments when no number in the list is valid", () => {
    expect(momentsFrom("soon,later")).toEqual(DEFAULT_MOMENTS);
    expect(momentsFrom("-1")).toEqual(DEFAULT_MOMENTS);
  });

  it("keeps the valid moments in order and drops the rest", () => {
    expect(momentsFrom("6, 0.5,2")).toEqual([0.5, 2, 6]);
    expect(momentsFrom("3,x,-2,1")).toEqual([1, 3]);
    expect(momentsFrom("0")).toEqual([0]);
  });
});

describe("isOutside", () => {
  const host = "127.0.0.1";

  it("counts http, https, ws and wss to another host as leaving the machine", () => {
    for (const u of ["https://fonts.gstatic.com/a.woff2", "http://example.com/", "wss://example.com/live", "ws://10.0.0.2:8080/"]) {
      expect(isOutside(new URL(u), host)).toBe(true);
    }
  });

  it("keeps the look's own host, on any port or scheme, and data and blob URLs", () => {
    for (const u of ["http://127.0.0.1:3100/", "ws://127.0.0.1:3100/_next/hmr", "http://127.0.0.1:8100/api/v1/briefing", "data:text/plain,hi", "blob:http://127.0.0.1:3100/x"]) {
      expect(isOutside(new URL(u), host)).toBe(false);
    }
  });
});
