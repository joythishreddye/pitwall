/** What a link to a race says of it: the tab, a search result and a shared link's card. */
import type { RaceDetail } from "@/lib/schemas/races";
import { replayPath } from "./files";

export interface RaceCardWords {
  title: string;
  description: string;
  /** The race's own picture, or null while there's no result to draw */
  picture: { width: number; height: number; alt: string; type: string } | null;
}

export function raceCard(race: RaceDetail): RaceCardWords {
  const title = `${race.name} ${race.season}`;
  const winner = race.results.find((r) => r.position_text === "1")?.driver;
  if (!winner) return { title, picture: null, description: `The ${race.season} ${race.name} has no result yet. It goes up here after the finish.` };
  // Only what the page can show: not every race has its laps
  const shows = replayPath(race.season, race.round) ? "See the race lap by lap" : "See the full result";
  const won = `${winner.forename} ${winner.surname} won the ${race.season} ${race.name}`;
  return {
    title,
    description: `${won}. ${shows}, and ask an AI race engineer how it was won.`,
    picture: { width: 1200, height: 630, type: "image/png", alt: `${won}: the race drawn across a chequered flag` },
  };
}
