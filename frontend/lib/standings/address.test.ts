import { expect, it } from "vitest";
import { seasonIn, standingsAddress } from "./address";

it("reads the season from the address, this one unless it names a year", () => {
  expect([null, "", "2021", "21", "abcd", "2031"].map(seasonIn)).toEqual([2026, 2026, 2021, 2026, 2026, 2031]);
});

it("keeps the driver in the address when there is one", () => {
  expect(standingsAddress(2021)).toBe("/standings?season=2021");
  expect(standingsAddress(2021, "max_verstappen")).toBe("/standings?season=2021&driver=max_verstappen");
});
