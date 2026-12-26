"use client";

import { usePathname } from "next/navigation";

const CREDITS = [
  { label: "Jolpica", href: "https://github.com/jolpica/jolpica-f1" },
  { label: "OpenF1", href: "https://openf1.org" },
  { label: "FastF1", href: "https://github.com/theOehrly/Fast-F1" },
  { label: "CC BY-NC-SA 4.0", href: "https://creativecommons.org/licenses/by-nc-sa/4.0/" },
] as const;

/**
 * Disclaimer and data credits, required by the sources' licenses (Barlow 13px, muted). The
 * homepage says them in one line along the map's foot; the races, a race's page, the standings and Compare in one at their end.
 */
export function SiteFooter() {
  const pathname = usePathname();
  if (pathname === "/") return <HomeCredit />;
  if (pathname === "/compare") return <RaceCredit outline={false} />;
  return /^\/(races(\/[^/]+)?|standings)$/.test(pathname) ? <RaceCredit outline /> : <SiteCredits />;
}

/**
 * The homepage's data in one line. Its link is the page with every source, its licence and the map outlines' own, which
 * the licences ask for; every other page spells them out.
 */
function HomeCredit() {
  return (
    <footer
      data-shell=""
      className="relative z-3 px-[clamp(16px,3vw,44px)] pb-3.5 font-body text-[13px] text-map-soft [-webkit-text-stroke:5px_var(--color-map-chalk)] [paint-order:stroke_fill] max-[759.98px]:pt-3.5"
    >
      Unofficial fan project, not affiliated with Formula 1. Results:{" "}
      <a
        href="https://github.com/joythishreddye/pitwall/blob/main/DATA_LICENSE.md"
        target="_blank"
        rel="noopener noreferrer"
        title="Data sources and licences"
        className="underline decoration-map-line underline-offset-2 hover:text-map-ink"
      >
        Jolpica F1
      </a>
      .
    </footer>
  );
}

/** Where the laps and the results come from, with their licences, and the track outlines on the pages that draw one. */
function RaceCredit({ outline }: { outline: boolean }) {
  return (
    <footer
      data-shell=""
      className="px-[clamp(16px,3vw,44px)] pt-[18px] pb-[19px] font-body text-[13px] leading-[1.45] text-map-soft max-[760px]:px-4 max-[760px]:pt-[21px] max-[760px]:pb-6 max-[760px]:text-[12px]"
    >
      {/* Each in one piece: a line put together from two sets its letters a hair apart from one */}
      {outline
        ? "Unofficial fan project, not affiliated with Formula 1. Data: OpenF1 and Jolpica F1 (CC BY-NC-SA 4.0). Track outline: julesr0y/f1-circuits-svg (CC BY 4.0)."
        : "Unofficial fan project, not affiliated with Formula 1. Data: OpenF1 and Jolpica F1 (CC BY-NC-SA 4.0)."}{" "}
      <a
        href="https://github.com/joythishreddye/pitwall/blob/main/DATA_LICENSE.md"
        target="_blank"
        rel="noopener noreferrer"
        // 44px tall for a finger, in the same line of text
        className="-my-3.5 inline-block py-3.5 underline decoration-map-line underline-offset-2 hover:text-map-ink"
      >
        Data licences
      </a>
      .
    </footer>
  );
}

function SiteCredits() {
  return (
    <footer data-shell="" className="border-t border-pw-rule font-body">
      <div className="mx-auto w-full max-w-[1440px] px-4 pt-[22px] pb-4 text-[13px] leading-relaxed text-pw-muted md:px-10">
        <p>
          Unofficial fan project. Not affiliated with Formula 1, the FIA or Formula One Management. F1 and related
          marks are trademarks of Formula One Licensing B.V.
        </p>
        <p className="mt-1">
          Race data from Jolpica, OpenF1 and FastF1, used non-commercially under CC BY-NC-SA 4.0. Circuit maps by
          julesr0y (CC BY 4.0) and bacinger (MIT). Driver photos © Formula 1.
        </p>
        {/* Each link's box is at least 44 by 44px for touch, by padding, not bigger text */}
        <nav aria-label="Data sources" className="mt-1 flex flex-wrap gap-x-4">
          {CREDITS.map(({ label, href }) => (
            <a
              key={href}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center underline decoration-pw-rule underline-offset-2 transition-colors duration-100 ease-out hover:text-pw-strong"
            >
              {label}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}
