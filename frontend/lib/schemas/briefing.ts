import { z } from "zod/v4";

// GET /api/v1/briefing (backend/app/briefing/page.py): the homepage's one request.

export const FaceSchema = z.object({
  code: z.string(),
  headshotUrl: z.string().nullable(),
  teamId: z.string().nullable(),
});

export const BriefingLineSchema = z.object({
  tag: z.string(),
  call: z.string(),
  detail: z.string(),
  drivers: z.array(FaceSchema),
  icon: z.string().nullable(),
  teamId: z.string().nullable(),
});

export const SessionSlotSchema = z.object({
  name: z.string(),
  label: z.string(),
  date: z.string(),
  start: z.string().nullable(),
  startText: z.string().nullable(),
  state: z.enum(["done", "live", "next", "later"]),
});

export const SessionsPictureSchema = z.object({
  kind: z.literal("sessions"),
  title: z.string(),
  circuit: z.string(),
  raceStart: z.string(),
  raceStartText: z.string(),
  sessions: z.array(SessionSlotSchema),
});

export const PodiumSlotSchema = z.object({
  position: z.number(),
  code: z.string(),
  driverRef: z.string(),
  name: z.string(),
  team: z.string(),
  teamId: z.string(),
  grid: z.number(),
  headshotUrl: z.string().nullable(),
});

export const PodiumPictureSchema = z.object({
  kind: z.literal("podium"),
  title: z.string(),
  raceId: z.number(),
  podium: z.array(PodiumSlotSchema),
});

export const TitleFightDriverSchema = z.object({
  driverRef: z.string(),
  code: z.string().nullable(),
  surname: z.string(),
  // "Andrea Kimi Antonelli", for the off-season's final table. Optional: the page may deploy before the API sends it
  name: z.string().nullish(),
  constructorRef: z.string().nullable(),
  rounds: z.array(z.number()),
  points: z.array(z.number()),
  // His season, for the champion's hero: Grand Prix wins, podiums and starts from pole (grid 1). Optional: the page
  // may deploy before the API sends them; null when the API can't count them
  wins: z.number().nullish(),
  podiums: z.number().nullish(),
  poles: z.number().nullish(),
});

export const TitleFightPictureSchema = z.object({
  kind: z.literal("title_fight"),
  title: z.string(),
  season: z.number(),
  afterRound: z.number(),
  drivers: z.array(TitleFightDriverSchema),
});

export const PictureSchema = z.discriminatedUnion("kind", [
  SessionsPictureSchema,
  PodiumPictureSchema,
  TitleFightPictureSchema,
]);

export const BriefingSchema = z.object({
  view: z.enum(["race_week", "after_race", "off_season"]),
  phase: z.enum(["countdown", "under_way", "results_soon"]).nullable(),
  zone: z.string(),
  eyebrow: z.string(),
  title: z.string(),
  meta: z.string(),
  intro: z.string(),
  lines: z.array(BriefingLineSchema),
  // Every driver in the drivers' table the page shows, with his photo. Optional: the page may deploy before the API sends it
  faces: z.array(FaceSchema).optional(),
  chips: z.array(z.string()),
  picture: PictureSchema,
  // The constructors' title winner's team id once it's decided: the tables' CHAMPION badge (the after-race lines carry
  // no TEAMS line). An older API sends none
  teamsChampion: z.string().nullish(),
  validUntil: z.string().nullable(),
  generatedAt: z.string(),
});

export type Face = z.infer<typeof FaceSchema>;
export type BriefingLine = z.infer<typeof BriefingLineSchema>;
export type SessionSlot = z.infer<typeof SessionSlotSchema>;
export type SessionsPicture = z.infer<typeof SessionsPictureSchema>;
export type PodiumPicture = z.infer<typeof PodiumPictureSchema>;
export type TitleFightDriver = z.infer<typeof TitleFightDriverSchema>;
export type TitleFightPicture = z.infer<typeof TitleFightPictureSchema>;
export type Briefing = z.infer<typeof BriefingSchema>;
