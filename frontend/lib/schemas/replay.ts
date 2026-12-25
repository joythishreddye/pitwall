import { z } from "zod/v4";

/** What the race page reads of a replay file (public/replays/<season>/<round>.json, written by build_replays.py). */
export const ReplaySchema = z.object({
  season: z.number(),
  round: z.number(),
  race: z.string(),
  circuit: z.string(),
  circuitId: z.string(),
  date: z.string(),
  laps: z.number().int().positive(),
  drivers: z
    .array(
      z.object({
        code: z.string(),
        name: z.string(),
        last: z.string(),
        team: z.string(),
        teamId: z.string(),
        number: z.string(),
        pos: z.number(),
        grid: z.number(),
        status: z.string(),
        laps: z.number(),
        raceTime: z.number().nullable(),
        laptimes: z.array(z.number()),
        stops: z.array(z.object({ lap: z.number(), dur: z.number().nullable() })),
        stints: z.array(z.tuple([z.number(), z.number(), z.enum(["S", "M", "H", "I", "W", "U", "T"]), z.number()])),
      }),
    )
    .min(1),
  rc: z.array(z.object({ t: z.number(), lap: z.number().nullable(), kind: z.string(), msg: z.string() })),
  checks: z.object({ estimatedLaps: z.array(z.object({ code: z.string(), lap: z.number() })).optional() }).optional(),
});
