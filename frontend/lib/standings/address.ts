/** The Standings page's address: its season, and the driver somebody picked. */
import { CURRENT_SEASON } from "@/lib/constants/season";

/** The first season there are standings for */
export const FIRST_SEASON = 2018;

/** The season an address asks for: this one unless it names a year. */
export const seasonIn = (asked: string | null) => (asked && /^\d{4}$/.test(asked) ? Number(asked) : CURRENT_SEASON);

export function standingsAddress(season: number, driver?: string | null): string {
  return `/standings?season=${season}${driver ? `&driver=${encodeURIComponent(driver)}` : ""}`;
}
