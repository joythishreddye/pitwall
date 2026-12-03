import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { isRaceId } from "@/lib/race-id";
import {
  RaceCalendarSchema,
  RaceDetailSchema,
  StrategyResponseSchema,
  SeasonsResponseSchema,
  type RaceCalendarItem,
  type RaceDetail,
  type DriverStrategy,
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

export function useRaceStrategy(raceId: number) {
  return useQuery<DriverStrategy[]>({
    queryKey: ["race-strategy", raceId],
    queryFn: async () => {
      const data = await api.get(`/api/v1/races/${raceId}/strategy`);
      return StrategyResponseSchema.parse(data);
    },
    enabled: isRaceId(raceId),
  });
}
