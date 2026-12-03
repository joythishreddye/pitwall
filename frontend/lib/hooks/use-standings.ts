import { useQuery } from "@tanstack/react-query";
import { z } from "zod/v4";
import { api } from "@/lib/api-client";
import {
  StandingsResponseSchema,
  DriverProgressionSchema,
  ConstructorProgressionSchema,
  type StandingsResponse,
  type DriverProgression,
  type ConstructorProgression,
} from "@/lib/schemas/standings";

/** A season's standings. `enabled` holds the call until the caller knows the season (the homepage waits for it). */
export function useStandings(year: number, type?: "driver" | "constructor", enabled = true) {
  return useQuery<StandingsResponse>({
    queryKey: ["standings", year, type],
    queryFn: async () => {
      const params: Record<string, string | number> = {};
      if (type) params.type = type;
      const data = await api.get(`/api/v1/standings/${year}`, { params });
      return StandingsResponseSchema.parse(data);
    },
    enabled,
  });
}

export function useStandingsProgression(year: number) {
  return useQuery<DriverProgression[]>({
    queryKey: ["standings-progression", year],
    queryFn: async () => {
      const data = await api.get(`/api/v1/standings/${year}/progression`);
      return z.array(DriverProgressionSchema).parse(data);
    },
  });
}

/** Every team's points round by round. `enabled` holds the call until the Constructors chart is shown. */
export function useConstructorProgression(year: number, enabled = true) {
  return useQuery<ConstructorProgression[]>({
    queryKey: ["constructor-progression", year],
    queryFn: async () => {
      const data = await api.get(`/api/v1/standings/${year}/constructor-progression`);
      return z.array(ConstructorProgressionSchema).parse(data);
    },
    enabled,
  });
}
