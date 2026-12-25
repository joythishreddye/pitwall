/**
 * What the season's line draws of each race: who led it, from which lap to which. Worked out from the lap files when the
 * site is built (app/races/lines/[season]), so a page showing a season reads one small file and not every race's laps.
 */
import { raceLaps, type RaceLaps, type Replay } from "@/lib/race/laps";
import { ordinal, storyOf } from "@/lib/race/story";

/** One driver's laps in front, from one change of leader to the next. */
export interface Spell {
  last: string;
  /** The team's ref, for its colour */
  team: string;
  from: number;
  to: number;
}

export interface RaceLine {
  round: number;
  laps: number;
  /** Every lap of the race, in order: each spell after the first is one change of leader */
  led: Spell[];
  /** One sentence on the race, from its laps. It goes under how the race was won ("Norris won from pole.") */
  fact: string;
  /** Seconds from the winner to the second car, or null when that one was laps down */
  margin: number | null;
}

export function raceLine(replay: Replay): RaceLine {
  const race = raceLaps(replay);
  const led: Spell[] = [];
  let leading = "";
  for (let lap = 1; lap <= race.laps; lap++) {
    const car = race.by[race.leaders[lap]];
    if (car.code === leading) led[led.length - 1].to = lap;
    else led.push({ last: car.last, team: car.teamId, from: lap, to: lap });
    leading = car.code;
  }
  const behind = race.cars[1]?.gaps[race.laps] ?? null;
  return { round: replay.round, laps: race.laps, led, fact: factOf(race), margin: behind === null ? null : Math.round(behind * 1000) / 1000 };
}

/** The line a race's own page has, but for the two that only say again where the winner started. */
function factOf(race: RaceLaps): string {
  const { view, headline, line } = storyOf(race);
  const [winner, second] = race.cars;
  if (view.kind === "drive" && view.driver !== winner.code) {
    const climber = race.by[view.driver];
    return `${climber.last} came from ${climber.fromPits ? "the pit lane" : ordinal(climber.start)} to finish ${ordinal(climber.finish)}.`;
  }
  if (headline === `${winner.last} leads every lap.`) {
    const gap = second?.gaps[race.laps];
    return `${winner.last} led all ${race.laps} laps${gap == null ? "" : `, with ${second.last} ${gap.toFixed(3)} seconds back at the flag`}.`;
  }
  return line;
}
