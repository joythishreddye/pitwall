/** Format milliseconds as lap time: 1:23.456 */
export function formatLapTime(ms: number | null | undefined): string {
  if (ms == null || ms <= 0) return "\u2014";
  // Round to whole milliseconds first: toFixed alone rounds 59.9996 s up to "60.000" after the minutes were split
  // off, which printed "60.000" for a minute and "1:60.000" for two
  const total = Math.round(ms);
  const minutes = Math.floor(total / 60000);
  const seconds = (total - minutes * 60000) / 1000;
  if (minutes > 0) {
    return `${minutes}:${seconds.toFixed(3).padStart(6, "0")}`;
  }
  return seconds.toFixed(3);
}

/** Format a race time: 1:35:23.504 (with hours from an hour; under one, as a lap time) */
export function formatRaceTime(ms: number | null | undefined): string {
  if (ms == null || ms <= 0) return "\u2014";
  // Round to whole milliseconds first, as formatLapTime does, so 3599999.6 ms reads 1:00:00.000
  const total = Math.round(ms);
  const hours = Math.floor(total / 3600000);
  if (hours === 0) return formatLapTime(total);
  const rest = total - hours * 3600000;
  const minutes = Math.floor(rest / 60000);
  const seconds = (rest - minutes * 60000) / 1000;
  return `${hours}:${String(minutes).padStart(2, "0")}:${seconds.toFixed(3).padStart(6, "0")}`;
}

/** Format gap: +1.234s or winner time */
export function formatGap(
  ms: number | null | undefined,
  winnerMs: number | null | undefined,
  status: string | null | undefined,
): string {
  if (status === "Finished" && ms != null && winnerMs != null && ms > winnerMs) {
    const gap = (ms - winnerMs) / 1000;
    return `+${gap.toFixed(3)}s`;
  }
  if (status && status !== "Finished") return status;
  if (ms != null) return formatRaceTime(ms);
  return "\u2014";
}

/** Position color class: gold for P1, silver for P2, bronze for P3 */
export function positionColor(pos: number | null): string {
  if (pos === 1) return "text-f1-gold";
  if (pos === 2) return "text-f1-silver";
  if (pos === 3) return "text-f1-bronze";
  return "text-f1-muted";
}

/** Format pit stop duration: 22.4s */
export function formatPitDuration(ms: number | null | undefined): string {
  if (ms == null) return "\u2014";
  return `${(ms / 1000).toFixed(1)}s`;
}

/**
 * Decimal places for championship points: none for whole points, one for a half point (a shortened race, like Spa
 * 2021), two for the 1950s' shared drives and fastest laps (a seventh of a point is 0.14). Rounded to hundredths
 * first, so a float sum like 25.000000001 still reads 25.
 */
export function pointsDecimals(points: number): number {
  const hundredths = Math.round(points * 100);
  if (hundredths % 100 === 0) return 0;
  return hundredths % 10 === 0 ? 1 : 2;
}

/** Format championship points: 25, 12.5 or 0.14. Rounding down hid the half (Spa 2021's 12.5 read 12) */
export function formatPoints(points: number): string {
  return points.toFixed(pointsDecimals(points));
}

/**
 * Strip common LLM markdown syntax so AI responses render as clean prose.
 * Handles bold, italic, headers, inline code, and horizontal rules.
 * Preserves newlines and list numbering — just removes the decoration.
 */
export function stripMarkdown(text: string): string {
  return (
    text
      // Headers: ## Heading → Heading
      .replace(/^#{1,6}\s+/gm, "")
      // Bold+italic: ***text*** or ___text___ ([^] matches newlines without /s flag)
      .replace(/\*{3}([^]*?)\*{3}/g, "$1")
      .replace(/_{3}([^]*?)_{3}/g, "$1")
      // Bold: **text** or __text__
      .replace(/\*{2}([^]*?)\*{2}/g, "$1")
      .replace(/_{2}([^]*?)_{2}/g, "$1")
      // Italic: *text* or _text_, not inside words, hugging its text, and ending before a space, a closing bracket
      // or punctuation. The end is a lookahead, so the next italic can start from the same space.
      .replace(/(^|[\s(])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?=$|[\s).,;:!?])/gm, "$1$2")
      .replace(/(^|[\s(])_([^_\s](?:[^_\n]*[^_\s])?)_(?=$|[\s).,;:!?])/gm, "$1$2")
      // Inline code: `code`
      .replace(/`([^`]+)`/g, "$1")
      // Horizontal rules
      .replace(/^[-*_]{3,}\s*$/gm, "")
      // Leading list markers: - item or * item (keep numbered lists: 1. item)
      .replace(/^[*\-]\s+/gm, "")
      // Trailing whitespace per line
      .replace(/[ \t]+$/gm, "")
      // Collapse 3+ consecutive blank lines to 2
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Format laps behind race leader: +1 Lap, +2 Laps, etc. */
export function formatLapsDown(
  driverLaps: number | null | undefined,
  winnerLaps: number | null | undefined,
): string {
  if (driverLaps == null || winnerLaps == null) return "\u2014";
  const diff = winnerLaps - driverLaps;
  if (diff <= 0) return "\u2014";
  return diff === 1 ? "+1 Lap" : `+${diff} Laps`;
}

/** True when a result has a finishing place: Jolpica's positionText is a number for every classified driver, a
 *  letter otherwise. Its `position` is set for everyone (a retirement can read 21), so it can't tell. */
export function isClassified(positionText: string | null | undefined): boolean {
  return positionText != null && /^\d+$/.test(positionText);
}

const UNCLASSIFIED: Record<string, string> = {
  R: "DNF", // retired
  W: "DNS", // withdrew: did not start
  D: "DSQ", // disqualified
  E: "DSQ", // excluded
  N: "NC", // not classified
  F: "DNQ", // failed to qualify
};

/** The position cell's word for a driver with no finishing place, from Jolpica's positionText (R, W, D, E, N, F).
 *  Any other letter reads DNF, as every unclassified result did before. */
export function unclassifiedLabel(positionText: string | null | undefined): string {
  // its own codes only: a lookup of "__proto__" would return an object, and rendering that throws
  const code = positionText ?? "";
  return Object.hasOwn(UNCLASSIFIED, code) ? UNCLASSIFIED[code] : "DNF";
}

/** The day a race ran at its circuit, for showing: the API's `local_date`, else its stored UTC `date`. `date` and
 *  `time` stay the UTC start that countdowns and past-or-next checks read. */
export function raceDay(race: { date: string | null; local_date?: string | null }): string | null {
  return race.local_date ?? race.date;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A race's calendar date (YYYY-MM-DD) as "06 Sep", or "06 Sep 2026" with the year. The day is the API's, never
 *  shifted by the reader's time zone. Intl's en-GB short month is "Sept" for September, the only four-letter one. */
export function formatRaceDate(date: string | null | undefined, withYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  // the day exists in that month ("2026-02-31" doesn't): day 0 of the next month is this month's last day
  const lastDay = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate() : 0;
  const day = m ? Number(m[3]) : 0;
  if (!m || !month || day < 1 || day > lastDay) return "—";
  return withYear ? `${m[3]} ${month} ${m[1]}` : `${m[3]} ${month}`;
}
