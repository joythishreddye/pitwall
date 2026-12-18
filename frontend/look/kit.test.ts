import { describe, expect, it } from "vitest";
import { DEFAULT_MOMENTS, momentsFrom } from "./kit";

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
