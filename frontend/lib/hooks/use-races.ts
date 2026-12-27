import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { isRaceId } from "@/lib/race-id";
import {
  RaceCalendarSchema,
  RaceDetailSchema,
  SeasonsResponseSchema,
  type RaceCalendarItem,
  type RaceDetail,
  type RaceInBrief,
  type Season,
} from "@/lib/schemas/races";

export function useSeasons() {
  return useQuery<Season[]>({
    queryKey: ["seasons"],
    queryFn: async () => {
      const data = await api.get("/api/v1/seasons");
      return SeasonsResponseSchema.parse(data);
    },
  });
}

/** A season's races. `enabled` holds the call until the caller knows the season (the homepage waits for it). */
export function useRaceCalendar(year: number, enabled = true) {
  return useQuery<RaceCalendarItem[]>({
    queryKey: ["races", year],
    queryFn: async () => {
      const data = await api.get(`/api/v1/seasons/${year}/races`);
      return RaceCalendarSchema.parse(data);
    },
    enabled,
  });
}

/** A race's name, place and day from a season's list a page before this one loaded, or null when none did. */
export function useRaceInBrief(raceId: number): RaceInBrief | null {
  const client = useQueryClient();
  const [brief] = useState(() => {
    const lists = client.getQueriesData<RaceCalendarItem[]>({ queryKey: ["races"] });
    return lists.flatMap(([, races]) => races ?? []).find((race) => race.id === raceId) ?? null;
  });
  return brief;
}

/** `fetch: false` only reads what another caller has fetched (the topbar names the race the page loaded). */
export function useRaceDetail(raceId: number, fetch = true) {
  return useQuery<RaceDetail>({
    queryKey: ["race", raceId],
    queryFn: async () => {
      const data = await api.get(`/api/v1/races/${raceId}`);
      return RaceDetailSchema.parse(data);
    },
    enabled: fetch && isRaceId(raceId),
  });
}
