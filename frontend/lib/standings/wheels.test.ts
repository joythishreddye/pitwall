import { describe, expect, it } from "vitest";
import { SLOT, Wheels } from "./wheels";

const FRAME = 1 / 60;

/** Every frame's turn while the hand moves this many degrees a frame, then lets the wheels come to rest. */
function rolled(aFrame: number[], fps = 60): number[] {
  const wheels = new Wheels();
  const turns: number[] = [];
  const step = () => {
    const before = wheels.at;
    wheels.step(1 / fps);
    turns.push(wheels.at - before);
  };
  for (const degrees of aFrame) {
    wheels.turn(degrees);
    step();
  }
  while (!wheels.still) step();
  return turns;
}

describe("Wheels", () => {
  it("only ever roll forward when the hand goes forward, however fast", () => {
    for (const speed of [0.5, 3, 12, 60, 400]) {
      for (const turn of rolled(Array.from({ length: 90 }, () => speed))) {
        expect(turn).toBeGreaterThanOrEqual(0);
        // Past half the way from one slot to the next of its shade a frame, it would look as if they rolled back
        expect(turn).toBeLessThan(SLOT / 2);
      }
    }
  });

  it("don't seem to roll back on a slow screen either", () => {
    for (const fps of [40, 30, 20, 8]) {
      for (const turn of rolled(Array.from({ length: 40 }, () => 200), fps)) expect(turn).toBeLessThan(SLOT / 2);
    }
  });

  it("roll back when the hand turns round, with nothing left over from before", () => {
    const wheels = new Wheels();
    wheels.turn(60);
    wheels.step(FRAME);
    const at = wheels.at;
    wheels.turn(-10);
    wheels.step(FRAME);
    expect(wheels.at).toBeLessThan(at);
  });

  it("turn as far as the car rolled", () => {
    expect(rolled([30]).reduce((sum, turn) => sum + turn, 0)).toBeCloseTo(30, 6);
  });

  it("are there at once when asked", () => {
    const wheels = new Wheels();
    wheels.turn(50);
    wheels.settle();
    expect([wheels.at, wheels.still]).toEqual([50, true]);
  });
});
