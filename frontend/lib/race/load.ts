import { api } from "@/lib/api-client";
import { isRaceId } from "@/lib/race-id";
import { RaceDetailSchema, type RaceDetail } from "@/lib/schemas/races";

/** Seconds an answer is kept, and how often a race whose day has come is asked for its result. */
const DAY = 86_400;
const WINDOW = 300;

/**
 * A race for what the server makes of it: its link's words and picture. Null for an id no race can have. An answer is
 * kept for a day, as the picture is, so reading every race's page costs the API each race once a day; the first visit
 * after that still gets the old one.
 *
 * A race kept without a result is asked for again once its day has come: the first visit in each five minutes asks (and
 * any that come before its answer does), the rest get what it brought. Each five minutes has an address of its own (the
 * API ignores `at`): at the first one's address, the site would hand out the old answer once more while it fetched the
 * new, and that visit may be the one that makes a shared link's card.
 */
export async function loadRace(id: string): Promise<RaceDetail | null> {
  if (!isRaceId(Number(id))) return null;
  const path = `/api/v1/races/${Number(id)}`;
  const race = RaceDetailSchema.parse(await api.get(path, { next: { revalidate: DAY } }));
  if (race.results.length || !race.date || race.date > new Date().toISOString().slice(0, 10)) return race;
  const at = Math.floor(Date.now() / 1000 / WINDOW);
  return RaceDetailSchema.parse(await api.get(path, { params: { at }, next: { revalidate: WINDOW } }));
}
