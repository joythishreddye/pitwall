import { describe, expect, it } from "vitest";
import { getTeamDarkHexColor, teamColorAsText } from "./teams";

describe("team colours on the new look", () => {
  it("gives each team the dark end of its gradient, by any of its refs", () => {
    expect(getTeamDarkHexColor("mercedes")).toBe("#0A6B5D");
    expect(getTeamDarkHexColor("red_bull")).toBe("#1B3766");
    // A display-name ref and a historical one find their team
    expect(getTeamDarkHexColor("Haas F1 Team")).toBe("#57595B");
    expect(getTeamDarkHexColor("alphatauri")).toBe("#31467A");
    expect(getTeamDarkHexColor("minardi")).toBe("#4E4E4E");
  });

  it("lets Red Bull and Ferrari be large text only, and Audi never", () => {
    expect(teamColorAsText("mercedes", false)).toBe(true);
    expect(teamColorAsText("red_bull", false)).toBe(false);
    expect(teamColorAsText("red_bull", true)).toBe(true);
    expect(teamColorAsText("ferrari", true)).toBe(true);
    expect(teamColorAsText("audi", true)).toBe(false);
    expect(teamColorAsText("minardi", true)).toBe(false);
  });
});
