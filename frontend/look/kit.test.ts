import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MOMENTS,
  isOutside,
  type MakeFolder,
  momentsFrom,
  outFrom,
  reserveRun,
  runName,
  runOf,
  shotsDir,
} from "./kit";

describe("outFrom", () => {
  const tmp = path.join("/tmp", "os-temp");

  it("uses look-shots/ in the temp folder when LOOK_OUT is unset or blank", () => {
    for (const v of [undefined, "", "  "]) expect(outFrom(v, tmp)).toBe(path.join(tmp, "look-shots"));
  });

  it("keeps a relative LOOK_OUT inside the temp folder, never in the folder the look runs from", () => {
    expect(outFrom("look-mine", tmp)).toBe(path.join(tmp, "look-mine"));
    expect(outFrom("mine/today", tmp)).toBe(path.join(tmp, "mine", "today"));
  });

  it("takes an absolute LOOK_OUT as it is", () => {
    expect(outFrom("/Users/x/shots", tmp)).toBe(path.join("/Users", "x", "shots"));
  });

  it("stops on a relative LOOK_OUT that climbs out of the temp folder, the repo included", () => {
    for (const v of ["..", "../shots", "a/../../shots", "../../Users/x/Formula 1/frontend/shots"]) {
      expect(() => outFrom(v, tmp)).toThrow("climbs out of the temp folder");
    }
  });

  it("keeps a relative LOOK_OUT that only looks like it climbs, or climbs back in", () => {
    expect(outFrom("..shots", tmp)).toBe(path.join(tmp, "..shots"));
    expect(outFrom("a/../b", tmp)).toBe(path.join(tmp, "b"));
  });
});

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

describe("reserveRun", () => {
  const out = path.join("/tmp", "look-shots");

  /** Stands in for mkdirSync without `recursive`: making a folder it has already made fails with EEXIST. */
  function folders() {
    const made: string[] = [];
    const make: MakeFolder = (dir) => {
      if (made.includes(dir)) {
        throw Object.assign(new Error(`EEXIST: file already exists, mkdir '${dir}'`), { code: "EEXIST" });
      }
      made.push(dir);
    };
    return { made, make };
  }

  it("gives runs that begin in the same second folders of their own", () => {
    const { made, make } = folders();
    const names = ["2026-12-19T22:05:03.120Z", "2026-12-19T22:05:03.120Z", "2026-12-19T22:05:03.900Z"].map((t) =>
      reserveRun(out, new Date(t), make),
    );
    expect(names).toEqual(["2026-12-19T22-05-03Z", "2026-12-19T22-05-03Z-2", "2026-12-19T22-05-03Z-3"]);
    expect(made).toEqual(names.map((n) => path.join(out, n)));
  });

  it("names a run that begins in another second for its own start", () => {
    const { make } = folders();
    reserveRun(out, new Date("2026-12-19T22:05:03Z"), make);
    expect(reserveRun(out, new Date("2026-12-19T22:05:04Z"), make)).toBe("2026-12-19T22-05-04Z");
  });

  it("stops on any other failure to make the folder instead of trying another name", () => {
    let tries = 0;
    const denied: MakeFolder = () => {
      tries++;
      throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    };
    expect(() => reserveRun(out, new Date("2026-12-19T22:05:03Z"), denied)).toThrow("EACCES");
    expect(tries).toBe(1);
  });
});

describe("runOf", () => {
  it("takes the run's name from LOOK_RUN, which global setup sets once for the whole run", () => {
    expect(runOf("2026-12-19T22-05-03Z")).toBe("2026-12-19T22-05-03Z");
    expect(runOf(" 2026-12-19T22-05-03Z-2 ")).toBe("2026-12-19T22-05-03Z-2");
  });

  it("stops when LOOK_RUN is unset or blank, since no folder was made for the run", () => {
    for (const v of [undefined, "", "  "]) expect(() => runOf(v)).toThrow("npm run look");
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
