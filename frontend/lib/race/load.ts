import { api } from "@/lib/api-client";
import { isRaceId } from "@/lib/race-id";
import { RaceDetailSchema, type RaceDetail } from "@/lib/schemas/races";

/**
 * A race for what the server makes of it: its link's words and picture. Null for an id no race can have. An answer is
 * kept for a day, as the picture is, so reading every race's page costs the API each race once a day. The first visit
 * after that still gets the old one, and a race kept without a result is asked for again once its day has come.
 */
export async function loadRace(id: string): Promise<RaceDetail | null> {
  if (!isRaceId(Number(id))) return null;
  const path = `/api/v1/races/${Number(id)}`;
  const race = RaceDetailSchema.parse(await api.get(path, { next: { revalidate: 86_400 } }));
  if (race.results.length || !race.date || race.date > new Date().toISOString().slice(0, 10)) return race;
  return RaceDetailSchema.parse(await api.get(path, { cache: "no-store" }));
}
