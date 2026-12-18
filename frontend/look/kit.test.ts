import { describe, expect, it } from "vitest";
import { DEFAULT_MOMENTS, isOutside, momentsFrom } from "./kit";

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
