import { raceStart, type Countdown } from "@/lib/hooks/use-countdown";

const MONTHS = [
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
];

/** A race's day (YYYY-MM-DD) as the race page writes it: "6 September", or "6 September 2026" with the year. */
export function formatDay(date: string | null | undefined, withYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || !month) return "Date to be confirmed";
  return `${Number(m[3])} ${month}${withYear ? ` ${m[1]}` : ""}`;
}

/** "3 days and 4 hours", then "4 hours and 12 minutes", then "12 minutes". */
export function told({ days, hours, minutes }: Countdown): string {
  const n = (v: number, what: string) => `${v} ${what}${v === 1 ? "" : "s"}`;
  if (days) return hours ? `${n(days, "day")} and ${n(hours, "hour")}` : n(days, "day");
  if (hours) return minutes ? `${n(hours, "hour")} and ${n(minutes, "minute")}` : n(hours, "hour");
  return minutes ? n(minutes, "minute") : "less than a minute";
}

/** "Sunday at 5:00 AM", on the reader's clock. */
export function clock(date: string, time: string): string {
  const start = new Date(raceStart(date, time));
  const day = start.toLocaleDateString("en", { weekday: "long" });
  return `${day} at ${start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}
