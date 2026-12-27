import type { Viewport } from "next";
import { Suspense } from "react";
import { Drawings, StandingsPage, StandingsWaiting } from "@/components/standings";

// Light top to bottom like the homepage, so a phone's browser bar takes the page's colour (--color-map-chalk)
export const viewport: Viewport = {
  themeColor: "#E6E8E8",
  colorScheme: "light",
};

/** The season and the driver are read from the address in the browser, so the page itself is one file for all of them. */
export default function Page() {
  return (
    <div data-light="" id="top" className="font-body leading-[1.35] text-map-ink">
      <Drawings />
      <Suspense fallback={<StandingsWaiting />}>
        <StandingsPage />
      </Suspense>
    </div>
  );
}
