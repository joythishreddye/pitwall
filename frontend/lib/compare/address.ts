/** The Compare page's address: its season, and the two drivers on the scales, the left one first. */

export type Pair = readonly [left: string, right: string];

export function compareAddress(season: number, pair?: Pair | null): string {
  return `/compare?season=${season}${pair ? `&drivers=${pair.map(encodeURIComponent).join(",")}` : ""}`;
}

/** The two an address asks for, or null when it doesn't name two. */
export function pairIn(asked: string | null): Pair | null {
  const refs = (asked ?? "").split(",").map((ref) => ref.trim());
  return refs.length === 2 && refs[0] && refs[1] && refs[0] !== refs[1] ? [refs[0], refs[1]] : null;
}
