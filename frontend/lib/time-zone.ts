// The longest IANA name is about 30 characters; the API drops anything past 64 anyway
const MAX_ZONE_LENGTH = 64;

/** The reader's IANA time zone ("America/Los_Angeles"), sent with each chat question so the race calendar can give
 * session times on the reader's clock as well as in UTC. Null when the browser can't say: the chat then answers in
 * UTC, as it did before. */
export function readerTimeZone(): string | null {
  try {
    const zone: unknown = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === "string" && zone.length > 0 && zone.length <= MAX_ZONE_LENGTH ? zone : null;
  } catch {
    return null;
  }
}
