import { expect, it } from "vitest";
import { compareAddress, pairIn } from "./address";

it("holds the season, and the two on the scales when there are two", () => {
  expect(compareAddress(2021)).toBe("/compare?season=2021");
  expect(compareAddress(2021, null)).toBe("/compare?season=2021");
  expect(compareAddress(2021, ["max_verstappen", "hamilton"])).toBe("/compare?season=2021&drivers=max_verstappen,hamilton");
});

it("reads back the two it wrote, the left one first", () => {
  for (const pair of [["norris", "hamilton"], ["hamilton", "norris"], ["de_vries", "a&b c"]] as const) {
    const asked = new URL(compareAddress(2023, pair), "https://example.org").searchParams;
    expect(asked.get("season")).toBe("2023");
    expect(pairIn(asked.get("drivers"))).toEqual(pair);
  }
});

it("asks for nobody unless it names two", () => {
  for (const asked of [null, "", "norris", "norris,", ",norris", "norris,norris", "norris,hamilton,russell", " , "]) expect(pairIn(asked), String(asked)).toBeNull();
  expect(pairIn(" norris , hamilton ")).toEqual(["norris", "hamilton"]);
});
