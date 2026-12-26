import { expect, it } from "vitest";
import { isLight } from "./light";

it("keeps the dark shell for the pages still on it, and only for pages that exist", () => {
  for (const dark of ["/standings", "/drivers", "/drivers/max_verstappen", "/predictions", "/live", "/academy", "/chat", "/dashboard"]) {
    expect(isLight(dark), dark).toBe(false);
  }
  for (const light of ["/", "/races", "/races/186", "/_not-found", "/standings/2024", "/drivers/a/b", "/chat/history", "/standingss"]) {
    expect(isLight(light), light).toBe(true);
  }
});
