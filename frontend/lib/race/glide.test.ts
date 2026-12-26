import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { land, lookingAs, spotOf, takeOff } from "./glide";

describe("a race's track on its way to its page", () => {
  it("stands in the middle of its box, as big as the box's tighter side lets it be", () => {
    // 77 by 48 px for an outline 500 units wide and 200 high: the width decides
    expect(spotOf({ left: 40, top: 70, width: 77, height: 48 }, { width: 500, height: 200 })).toEqual({ x: 78.5, y: 94, unit: 77 / 500 });
    // As high as it's wide: the height does
    expect(spotOf({ left: 0, top: 0, width: 77, height: 48 }, { width: 500, height: 500 }).unit).toBe(48 / 500);
  });

  it("starts looking as it did on the Races page", () => {
    const from = { x: 1300, y: 830, unit: 0.25 };
    expect(lookingAs(from, { x: 80, y: 94, unit: 0.125 })).toBe("translate(1220px, 736px) scale(2)");
    expect(lookingAs(from, from)).toBe("translate(0px, 0px) scale(1)");
  });
});

describe("whether it glides", () => {
  const PLAIN = { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  let now = 0;
  let still = false;

  /** A track drawn with its top left corner here; `boxes` is 0 for one that isn't drawn at all. */
  const track = (left: number, top: number, boxes = 1) =>
    ({
      getClientRects: () => ({ length: boxes }),
      getBoundingClientRect: () => ({ left, top, width: 50, height: 50 }),
      viewBox: { baseVal: { width: 500, height: 500 } },
      animate: (frames: Keyframe[]) => ({ frames, currentTime: 0 }),
    }) as unknown as SVGSVGElement;
  const there = track(40, 70);

  beforeEach(() => {
    now = 1000;
    still = false;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("window", { innerHeight: 900, matchMedia: () => ({ matches: still }), scrollTo: () => {} });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does after a plain press, from where the track stood", () => {
    takeOff(13, track(600, 400), PLAIN);
    expect(land(13, there)).toMatchObject({ frames: [{ transform: "translate(560px, 330px) scale(1)" }, { transform: "none" }], currentTime: 0 });
  });

  it.each(["metaKey", "ctrlKey", "shiftKey", "altKey"])("doesn't after a press with %s, which opens the race somewhere else", (key) => {
    takeOff(13, track(600, 400), { ...PLAIN, [key]: true });
    expect(land(13, there)).toBeNull();
  });

  it("doesn't with reduced motion, or from a track that's off the screen, not drawn or not there", () => {
    still = true;
    takeOff(13, track(600, 400), PLAIN);
    expect(land(13, there)).toBeNull();
    still = false;
    for (const from of [track(600, 950), track(600, -80), track(600, 400, 0), null]) {
      takeOff(13, from, PLAIN);
      expect(land(13, there)).toBeNull();
    }
  });

  it("doesn't to another race's page, or once the press is long past", () => {
    takeOff(13, track(600, 400), PLAIN);
    expect(land(14, there)).toBeNull();
    now += 8001;
    expect(land(13, there)).toBeNull();
  });

  it("carries on when the page draws it again, and is over when it's over", () => {
    takeOff(13, track(600, 400), PLAIN);
    land(13, there);
    now += 200;
    expect(land(13, there)).toMatchObject({ currentTime: 200 });
    now += 320;
    expect(land(13, there)).toBeNull();
  });
});
