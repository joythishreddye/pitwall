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
