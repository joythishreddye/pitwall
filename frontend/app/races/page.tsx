import type { Viewport } from "next";
import { Suspense } from "react";
import { CarSymbol, RacesPage, RacesWaiting } from "@/components/races";

// Light top to bottom like the homepage, so a phone's browser bar takes the page's colour (--color-map-chalk)
export const viewport: Viewport = {
  themeColor: "#E6E8E8",
  colorScheme: "light",
};

/** The season is read from the address in the browser, so the page itself is one file for all of them. */
export default function Page() {
  return (
    // The letters at the system's own weight, as the homepage has them (globals.css); `antialiased` thins them on a Mac
    <div data-light="" id="top" className="font-body text-map-ink subpixel-antialiased">
      <CarSymbol />
      <Suspense fallback={<RacesWaiting />}>
        <RacesPage />
      </Suspense>
    </div>
  );
}
