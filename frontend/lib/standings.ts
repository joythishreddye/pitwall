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

/**
 * A points chart's axis: round steps (1, 2 or 5 times a power of ten) from zero up to the first step at or above the
 * most points, five steps at most, so the gridlines read 100, 200, 300, 400, 500 rather than 111, 223, 334, 445.
 * Points come in halves at most, so a step is never under 1.
 */
export function pointsAxis(most: number): { max: number; ticks: number[] } {
  const top = Math.max(most, 1);
  const rough = top / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power);
  const count = Math.ceil(top / step);
  return { max: count * step, ticks: Array.from({ length: count }, (_, i) => (i + 1) * step) };
}
