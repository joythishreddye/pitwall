import type { Briefing, BriefingLine, SessionSlot } from "@/lib/schemas/briefing";

/** The homepage's question box (TEAM RADIO), which the top bar's ASK jumps to. */
export const ASK_BOX_ID = "ask";

// Plain helpers for the homepage (components/home/): they read the briefing's own text and numbers, and add nothing
// the data doesn't say.

/** "ROUND 22 OF 23" anywhere in a line, as numbers; null when the line names no round. */
export function roundOf(text: string): { round: number; of: number } | null {
  const m = /\bround (\d+) of (\d+)\b/i.exec(text);
  return m ? { round: Number(m[1]), of: Number(m[2]) } : null;
}

/**
 * The round the page's standings should have reached: the race just run after a race, the one before this week's in
 * race week (0 before a season's first race), and the season's last in the off-season. Null when the briefing names
 * no round.
 */
export function standingsRound(b: Pick<Briefing, "view" | "eyebrow" | "meta">): number | null {
  if (b.view === "off_season") return roundOf(b.meta)?.round ?? null;
  const r = roundOf(b.eyebrow);
  if (!r) return null;
  return b.view === "race_week" ? r.round - 1 : r.round;
}

/**
 * Whether a standings table holds its round's Grand Prix. Jolpica's wins count Grands Prix only, so a table stored
 * after a round's sprint but before its Grand Prix has fewer wins than its round (backend snapshot.py says the same).
 * The page claims nothing from such a table: no win count, no CHAMPION badge. A Grand Prix cancelled after its sprint
 * reads the same way, so the page then claims less, never more.
 */
export function holdsGrandPrix(standings: { round: number; driver_standings?: { wins: number }[] | null }): boolean {
  const wins = (standings.driver_standings ?? []).reduce((sum, d) => sum + d.wins, 0);
  return standings.round > 0 && wins >= standings.round;
}

/** A briefing time, "Fri 4 Dec, 1:30 am PST", in its three parts; null for any other shape. */
export function splitStartText(text: string | null): { day: string; time: string; zone: string } | null {
  if (!text) return null;
  const m = /^(\S+ \d{1,2} \S+), (\d{1,2}:\d{2} [ap]m) (\S+)$/.exec(text.trim());
  return m ? { day: m[1], time: m[2], zone: m[3] } : null;
}

/**
 * The one zone every timed session is in, for the weekend's single "ALL TIMES" label; null when they differ (a weekend
 * across the reader's clock change), so each time keeps its own zone, or with no session times.
 */
export function weekendZone(sessions: SessionSlot[]): string | null {
  const zones = new Set(sessions.map((s) => splitStartText(s.startText)?.zone).filter((z): z is string => !!z));
  return zones.size === 1 ? [...zones][0] : null;
}

/** The weekend's span from its first session to its last, "Fri 4 to Sun 6 Dec"; null with no session times. */
export function weekendSpan(sessions: SessionSlot[]): string | null {
  const days = sessions.map((s) => splitStartText(s.startText)?.day).filter((d): d is string => !!d);
  if (days.length === 0) return null;
  const first = days[0];
  const last = days[days.length - 1];
  if (first === last) return first;
  const [, firstDate, firstMonth] = first.split(" ");
  const [lastWeekday, lastDate, lastMonth] = last.split(" ");
  const from = firstMonth === lastMonth ? `${first.split(" ")[0]} ${firstDate}` : first;
  return `${from} to ${lastWeekday} ${lastDate} ${lastMonth}`;
}

/** "Antonelli wins in Lusail" as the hero's name and its subline; a title with no "wins" is all name. */
export function splitWinTitle(title: string): { name: string; sub: string | null } {
  const at = title.indexOf(" wins ");
  if (at <= 0) return { name: title, sub: null };
  return { name: title.slice(0, at), sub: title.slice(at + 1) };
}

/**
 * A race's name for the hero: without "Grand Prix" ("Abu Dhabi"), over "The season finale" at the last round (the
 * board's subline) and "Grand Prix" otherwise, so a name like "Australian" still reads as its race.
 */
export function raceWeekName(title: string, round: { round: number; of: number } | null): { name: string; sub: string } {
  const name = title.replace(/\s+Grand Prix$/i, "").trim() || title;
  if (round && round.round === round.of) return { name, sub: "The season finale" };
  return { name, sub: "Grand Prix" };
}

/** The after-race meta line, "Qatar Grand Prix · Round 22 of 23 · Sun 29 Nov", from the briefing's meta and eyebrow. */
export function afterRaceMeta(meta: string, eyebrow: string): string {
  const parts = meta.split(" · ");
  const r = roundOf(eyebrow);
  const round = r ? `Round ${r.round} of ${r.of}` : null;
  const race = parts[0];
  const day = parts.length > 1 ? parts[parts.length - 1] : null;
  return [race, round, day].filter((p): p is string => !!p).join(" · ");
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 22nd. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  if (n % 10 === 1) return `${n}st`;
  if (n % 10 === 2) return `${n}nd`;
  if (n % 10 === 3) return `${n}rd`;
  return `${n}th`;
}

/** Where a driver started, in a word or two: "pole", "second", "19th", "the pit lane" (grid 0). */
export function gridPlace(grid: number | null): string | null {
  if (grid == null) return null;
  if (grid === 0) return "the pit lane";
  if (grid === 1) return "pole";
  const words = ["second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
  return words[grid - 2] ?? ordinal(grid);
}

/** Where a driver started, in a sentence: "pole", "second on the grid", "the pit lane" (grid 0). */
export function gridWords(grid: number | null): string | null {
  const place = gridPlace(grid);
  return grid != null && grid > 1 ? `${place} on the grid` : place;
}

/** A gap in seconds as the standfirst says it: "31.476 seconds". */
export function gapSeconds(ms: number, winnerMs: number): string {
  return `${((ms - winnerMs) / 1000).toFixed(3)} seconds`;
}

/**
 * The after-race standfirst: where the winner started, his win count when the standings have this race, and his
 * margin over second when both finished on time. "From second on the grid to Antonelli's 10th win of 2026, 31.476
 * seconds ahead of Russell."
 */
export function afterRaceStandfirst(args: {
  winner: string;
  grid: number | null;
  wins: number | null;
  season: number | null;
  second: { name: string; ms: number | null } | null;
  winnerMs: number | null;
}): string | null {
  const from = gridWords(args.grid);
  if (!from) return null;
  const head =
    args.wins != null && args.wins > 0 && args.season != null
      ? `From ${from} to ${args.winner}'s ${ordinal(args.wins)} win of ${args.season}`
      : `${args.winner} won from ${from}`;
  const s = args.second;
  const margin =
    s && s.ms != null && args.winnerMs != null && s.ms > args.winnerMs
      ? `, ${gapSeconds(s.ms, args.winnerMs)} ahead of ${s.name}`
      : "";
  return `${head}${margin}.`;
}

/**
 * The champion a line names as decided ("Antonelli is champion: 111 points clear.", "Antonelli is the 2026
 * champion."), as his code; null while the title is open, and for a reigning champion, which is last season's.
 */
export function decidedChampion(lines: BriefingLine[]): string | null {
  for (const line of lines) {
    if (line.tag !== "TITLE" && line.tag !== "CHAMPION") continue;
    if (!/\bis (?:the \d{4} )?champion\b/i.test(line.call)) continue;
    return line.drivers[0]?.code ?? null;
  }
  return null;
}

/**
 * The champion hero's sentence once its stats carry his wins: his final total and his margin, "Antonelli finished the
 * season on 445 points, 104 clear of Verstappen." Level on points, the title went on countback, and the sentence
 * says so without his wins (the stats say them). Null with no runner-up, or a runner-up ahead (not the final order):
 * the engineer's own line says it then.
 */
export function championStandfirst(
  champion: { surname: string; points: number },
  runnerUp: { surname: string; points: number } | undefined,
): string | null {
  if (!runnerUp) return null;
  const gap = Math.round((champion.points - runnerUp.points) * 10) / 10;
  if (gap < 0) return null;
  if (gap === 0) {
    return `${champion.surname} finished the season level with ${runnerUp.surname} on ${formatPoints(champion.points)} points and took the title on countback.`;
  }
  return `${champion.surname} finished the season on ${formatPoints(champion.points)} points, ${formatPoints(gap)} clear of ${runnerUp.surname}.`;
}

/**
 * The champion's season in the numbers his sentence doesn't say: Grand Prix wins, podiums and starts from pole (grid
 * 1, not qualifying: a grid penalty moves a pole). All three or none (DESIGN.md: three stats): a round without
 * results leaves podiums and poles uncounted, and an older API sends none, so the engineer's line says his wins.
 */
export function championStats(
  season: { wins?: number | null; podiums?: number | null; poles?: number | null } | undefined,
): { value: string; label: string }[] {
  if (season?.wins == null || season.podiums == null || season.poles == null) return [];
  return [
    { value: String(season.wins), label: season.wins === 1 ? "WIN" : "WINS" },
    { value: String(season.podiums), label: season.podiums === 1 ? "PODIUM" : "PODIUMS" },
    { value: String(season.poles), label: season.poles === 1 ? "START ON POLE" : "STARTS ON POLE" },
  ];
}

/** A line by its tag. */
export function lineByTag(lines: BriefingLine[], tag: string): BriefingLine | undefined {
  return lines.find((l) => l.tag === tag);
}

/**
 * The off-season hero's champion, the one rule for the hero and the page around it: the briefing calls the title
 * decided, its meta and the title fight both reach the season's last round, and the fight's leader is that driver.
 * `line` is the line the hero tells (CHAMPION, else TITLE). Null: the plain OFF-SEASON hero.
 */
export function offSeasonChampion(
  briefing: Pick<Briefing, "meta" | "lines">,
  picture: { afterRound: number; drivers: { code?: string | null }[] },
): { code: string; line: BriefingLine | undefined } | null {
  const code = decidedChampion(briefing.lines);
  const r = roundOf(briefing.meta);
  if (!code || !r || r.round !== r.of || picture.afterRound !== r.of) return null;
  if (picture.drivers[0]?.code !== code) return null;
  return { code, line: lineByTag(briefing.lines, "CHAMPION") ?? lineByTag(briefing.lines, "TITLE") };
}

/** TEAM RADIO's lines: the briefing's, less the ones the hero or a panel already tells (a story is said once). */
export function radioLines(lines: BriefingLine[], toldElsewhere: (string | undefined)[]): BriefingLine[] {
  return lines.filter((l) => !toldElsewhere.includes(l.tag));
}

/** Points behind the leader with a true minus sign, "−111" ("−0.5" after a half-points race); the leader shows nothing. */
export function pointsBehind(points: number, leader: number): string | null {
  // Totals come in halves at most, so rounding to a tenth only clears float noise
  const gap = Math.round((leader - points) * 10) / 10;
  return gap > 0 ? `−${formatPoints(gap)}` : null;
}

/** Points as an integer (a half-points race still shows its half). */
export function formatPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

/** The countdown's four boxes, two digits each: days, hours, minutes, seconds. */
export function countdownBoxes(
  left: { days: number; hours: number; minutes: number; seconds: number } | null,
): string[] {
  const parts = left ?? { days: 0, hours: 0, minutes: 0, seconds: 0 };
  return [parts.days, parts.hours, parts.minutes, parts.seconds].map((n) => String(Math.max(0, n)).padStart(2, "0"));
}

/** A calendar race's start as an instant, from its UTC date and time ("2026-12-06", "13:00:00"); null with no time. */
export function raceStartInstant(date: string | null, time: string | null): Date | null {
  if (!date || !time) return null;
  const at = Date.parse(`${date}T${time.endsWith("Z") ? time : `${time}Z`}`);
  return Number.isNaN(at) ? null : new Date(at);
}

/**
 * The next race on a calendar: the first still ahead, by start time (under way counts: within 3 hours of lights
 * out), so a Saturday night race counts on its own day. A race with a date but no start time yet orders by its
 * date and stays ahead until that day ends (UTC), as the briefing orders it. Null when every race has run.
 */
export function nextRace<T extends { date: string | null; time: string | null }>(races: T[], now: number): T | null {
  const UNDER_WAY_MS = 3 * 60 * 60_000;
  const DAY_MS = 24 * 60 * 60_000;
  let best: { race: T; at: number } | null = null;
  for (const race of races) {
    const start = raceStartInstant(race.date, race.time);
    const day = race.date ? Date.parse(`${race.date}T00:00:00Z`) : Number.NaN;
    const at = start ? start.getTime() : day;
    if (Number.isNaN(at)) continue;
    const until = start ? at + UNDER_WAY_MS : at + DAY_MS;
    if (until <= now) continue;
    if (!best || at < best.at) best = { race, at };
  }
  return best?.race ?? null;
}

/** The calendar's races after the one just run (by id): the race on file can't be its own next race. */
export function racesAfter<T extends { id: number; date: string | null }>(races: T[], ranId: number): T[] {
  const ran = races.find((r) => r.id === ranId);
  return races.filter((r) => r.id !== ranId && (!ran?.date || !r.date || r.date > ran.date));
}

/** "Sun 6 Dec · 5:00 am PST" in the reader's zone, as the briefing writes its times. */
export function startInZone(at: Date, timeZone: string | undefined): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
    timeZone,
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const dayPeriod = get("dayPeriod").toLowerCase().replace(/\./g, "");
  return `${get("weekday")} ${get("day")} ${get("month")} · ${get("hour")}:${get("minute")} ${dayPeriod} ${get("timeZoneName")}`;
}

/** F1's square driver photos come in widths named by its "Ncol" transforms; 6col is the largest worth a hero. */
const F1_PHOTO_WIDTHS = [
  ["2col", 206],
  ["4col", 432],
  ["6col", 658],
] as const;

/**
 * The hero photo's candidates, so the browser picks the width it draws (the desktop hero stands about 480px tall,
 * where the 206px photo blurs); undefined for a link that isn't one of F1's sized photos.
 */
export function heroPhotoSrcSet(url: string): string | undefined {
  if (!/\/\d+col\//.test(url)) return undefined;
  return F1_PHOTO_WIDTHS.map(([size, width]) => `${url.replace(/\/\d+col\//, `/${size}/`)} ${width}w`).join(", ");
}
