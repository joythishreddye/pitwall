/** The words for a race with no lap file: what its result says, and that nothing between the start and the finish is known. */
import type { Car, RaceLaps } from "./laps";
import { ordinal, type Answer, type Story, type View } from "./story";

/** Why the flag's line only joins two places. */
export type NoLaps = "none" | "failed";

const from = (car: Car) => (car.fromPits ? "the pit lane" : car.start === 1 ? "pole" : ordinal(car.start));
const drive = (car: Car): View => ({ kind: "drive", driver: car.code, from: 0, to: 1 });
const margin = (race: RaceLaps) => {
  const gap = race.cars[1]?.gaps[1];
  return gap == null ? null : `${gap.toFixed(3)} seconds`;
};

export function endsStory(race: RaceLaps, why: NoLaps): Story {
  const [winner, second] = race.cars;
  const by = margin(race);
  const won = by ? `${by} ahead of ${second.last}. ` : "";
  return {
    view: drive(winner),
    headline: `${winner.last} wins from ${from(winner)}.`,
    line:
      won +
      (why === "none"
        ? "There's no lap-by-lap data for this race, so the line only joins the start to the finish."
        : "The lap-by-lap data didn't load, so the line only joins the start to the finish."),
    marks: [],
  };
}

export function endsAnswers(race: RaceLaps, finished: (car: Car) => boolean): Answer[] {
  const out: Answer[] = [];
  const [winner, second] = race.cars;
  const by = margin(race);
  if (by) {
    out.push({
      key: "close",
      question: "How close was it at the end?",
      answer: `${winner.last} finished ${by} ahead of ${second.last}.`,
      view: drive(winner),
    });
  }
  const gained = (car: Car) => car.start - car.finish;
  const most = race.cars.filter(finished).reduce<Car | null>((a, b) => (!a || gained(b) > gained(a) ? b : a), null);
  if (most && gained(most) >= 2) {
    out.push({
      key: "climb",
      question: "Who gained the most places?",
      answer: `${most.last}, up ${gained(most)} places: ${most.fromPits ? "from the pit lane" : `${ordinal(most.start)} on the grid`}, ${ordinal(most.finish)} at the flag.`,
      view: drive(most),
    });
  }
  return out;
}
