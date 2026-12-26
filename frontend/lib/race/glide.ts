// A race opened from the Races page: its little track there glides to its place above the flag here, so the page that
// opens is seen to be the race that was picked. The Races page is gone by the time the race's own is drawn, so where the
// track stood is kept in between.

const MS = 520;
/** A press whose race hasn't opened by now went somewhere else. */
const STALE_MS = 8000;
const EASE = "cubic-bezier(.3,.7,.2,1)";

/** A drawing on the screen: its middle, and how many pixels one of its own units takes. */
export interface Spot {
  x: number;
  y: number;
  unit: number;
}

let flight: { race: number; from: Spot; left: number; landing: number | null } | null = null;

/** Where an outline stands. It's drawn as big as its box allows, in the middle of it. */
export function spotOf(box: { left: number; top: number; width: number; height: number }, view: { width: number; height: number }): Spot {
  return {
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
    unit: Math.min(box.width / view.width, box.height / view.height),
  };
}

const spot = (track: SVGSVGElement) => spotOf(track.getBoundingClientRect(), track.viewBox.baseVal);

/** How a drawing at `to` is moved to look as it did at `from`. */
export const lookingAs = (from: Spot, to: Spot) => `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.unit / to.unit})`;

/**
 * The race's track leaves from here. A track that isn't on the screen stays, and the race opens as it always did. So does
 * one pressed to open in a tab of its own.
 */
export function takeOff(
  race: number,
  track: SVGSVGElement | null | undefined,
  press: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean },
) {
  flight = null;
  if (press.metaKey || press.ctrlKey || press.shiftKey || press.altKey) return;
  if (!track?.getClientRects().length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const from = spot(track);
  if (from.y > 0 && from.y < window.innerHeight) flight = { race, from, left: performance.now(), landing: null };
}

/** Lands it here. The page draws its bar again as the race's own data comes in, so a second call carries the move on. */
export function land(race: number, track: SVGSVGElement): Animation | null {
  if (flight?.race !== race) return null;
  if (flight.landing === null) {
    if (performance.now() - flight.left > STALE_MS) {
      flight = null;
      return null;
    }
    // The page a race was picked from may have been scrolled, and the new one goes to its top only after this
    window.scrollTo({ top: 0, behavior: "instant" });
    flight.landing = performance.now();
  }
  const gone = performance.now() - flight.landing;
  if (gone >= MS) {
    flight = null;
    return null;
  }
  const move = track.animate([{ transform: lookingAs(flight.from, spot(track)) }, { transform: "none" }], { duration: MS, easing: EASE });
  move.currentTime = gone;
  return move;
}
