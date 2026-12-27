import { z } from "zod/v4";

/**
 * A season's championship after every round (GET /standings/{year}/table). Each driver's and team's lists run beside
 * `rounds`, which stop at the last round with whole standings; a season with nothing to show has none.
 */
export const SeasonTableSchema = z.object({
  season: z.number(),
  rounds: z.array(z.number()),
  // The rounds with a sprint too. Optional: an answer kept from before the field still parses
  sprints: z.array(z.number()).default([]),
  drivers: z.array(
    z.object({
      ref: z.string(),
      code: z.string().nullable(),
      forename: z.string(),
      surname: z.string(),
      position: z.number(),
      points: z.number(),
      wins: z.number(),
      teams: z.array(z.object({ ref: z.string(), from_round: z.number() })),
      // Points and place after each round, sprints included; null before he's in the table
      after: z.array(z.number().nullable()),
      places: z.array(z.number().nullable()),
      // How each Grand Prix ended: a place ("1"), a letter for none (lib/standings/season.ts), null if he wasn't entered
      results: z.array(z.string().nullable()),
    }),
  ),
  teams: z.array(
    z.object({
      ref: z.string(),
      name: z.string(),
      position: z.number(),
      points: z.number(),
      wins: z.number(),
      after: z.array(z.number().nullable()),
    }),
  ),
});

export type SeasonTable = z.infer<typeof SeasonTableSchema>;
