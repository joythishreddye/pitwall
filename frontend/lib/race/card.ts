/** What a link to a race says of it: the tab, a search result and a shared link's card. */
import type { RaceDetail } from "@/lib/schemas/races";
import { replayPath } from "./files";

export function raceCard(race: RaceDetail): { title: string; description: string } {
  const title = `${race.name} ${race.season}`;
  const winner = race.results.find((r) => r.position_text === "1")?.driver;
  if (!winner) return { title, description: `The ${race.season} ${race.name} has no result yet. It goes up here after the finish.` };
  // Only what the page can show: not every race has its laps
  const shows = replayPath(race.season, race.round) ? "See the race lap by lap" : "See the full result";
  return { title, description: `${winner.forename} ${winner.surname} won the ${race.season} ${race.name}. ${shows}, and ask an AI race engineer how it was won.` };
}
