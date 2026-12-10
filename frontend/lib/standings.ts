import { holdsGrandPrix } from "@/lib/home";

/**
 * The standings page's subtitle: "Final standings · 2026 season" once the table is the season's last, else
 * "Round 21 · 2026 season". Final means what the homepage's FINAL STANDINGS means: the table reaches the last round
 * on the season's calendar, every race on it has a winner, and the table holds that round's Grand Prix, never a
 * table stored after the finale's sprint (holdsGrandPrix). With no calendar yet it says the round, claiming nothing
 * the data doesn't show.
 */
export function standingsSubtitle(
  standings: { round: number; driver_standings?: { wins: number }[] | null },
  races: { round: number; winner?: unknown }[],
  season: number,
): string {
  const lastRound = Math.max(0, ...races.map((r) => r.round));
  const final =
    races.length > 0 &&
    standings.round === lastRound &&
    races.every((r) => r.winner != null) &&
    holdsGrandPrix(standings);
  return `${final ? "Final standings" : `Round ${standings.round}`} · ${season} season`;
}
