import { describe, expect, it } from "vitest";
import { hasPassed } from "@/lib/hooks/use-passed";

const AT = "2026-11-27T18:00:00Z";
const at = Date.parse(AT);

describe("hasPassed", () => {
  it("is false before the instant, to the millisecond", () => {
    expect(hasPassed(AT, at - 60_000)).toBe(false);
    expect(hasPassed(AT, at - 1)).toBe(false);
  });

  it("is true from the instant on", () => {
    expect(hasPassed(AT, at)).toBe(true);
    expect(hasPassed(AT, at + 31_000)).toBe(true);
  });

  it("never passes with no instant or an unreadable one", () => {
    expect(hasPassed(null, at + 31_000)).toBe(false);
    expect(hasPassed("", at + 31_000)).toBe(false);
    expect(hasPassed("not a time", at + 31_000)).toBe(false);
  });

  it("reads the instant's zone", () => {
    // 18:00 in UTC is 19:00 at +01:00: the same moment, so both pass together
    expect(hasPassed("2026-11-27T19:00:00+01:00", at - 1)).toBe(false);
    expect(hasPassed("2026-11-27T19:00:00+01:00", at)).toBe(true);
  });
});
