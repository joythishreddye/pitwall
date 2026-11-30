import { afterEach, describe, expect, it, vi } from "vitest";
import { readerTimeZone } from "@/lib/time-zone";

/** Makes Intl.DateTimeFormat report `zone` as the browser's time zone. */
function browserZone(zone: unknown) {
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
    () => ({ resolvedOptions: () => ({ timeZone: zone }) }) as unknown as Intl.DateTimeFormat,
  );
}

describe("readerTimeZone", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives the browser's IANA time zone", () => {
    browserZone("America/Los_Angeles");
    expect(readerTimeZone()).toBe("America/Los_Angeles");
  });

  it("reads the real Intl API without throwing", () => {
    const zone = readerTimeZone();
    expect(zone === null || typeof zone === "string").toBe(true);
  });

  it("gives null when the browser reports no zone", () => {
    for (const zone of [undefined, null, "", 5]) {
      browserZone(zone);
      expect(readerTimeZone(), String(zone)).toBeNull();
    }
  });

  it("gives null for a name longer than any real zone, which the API would drop", () => {
    browserZone("A".repeat(65));
    expect(readerTimeZone()).toBeNull();
  });

  it("gives null when Intl itself throws, so the question is still sent", () => {
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new RangeError("no Intl data");
    });
    expect(readerTimeZone()).toBeNull();
  });
});
