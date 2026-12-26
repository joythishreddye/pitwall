import { z } from "zod/v4";

/** A season's file of who led each race (app/races/lines/[season]); lib/races/lines.ts makes it and says what each part is. */
export const RaceLinesSchema = z.array(
  z.object({
    round: z.number(),
    laps: z.number(),
    led: z.array(z.object({ last: z.string(), team: z.string(), from: z.number(), to: z.number() })).min(1),
    fact: z.string(),
    margin: z.number().nullable(),
  }),
);
