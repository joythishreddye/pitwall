"use client";

import { usePathname } from "next/navigation";

const CREDITS = [
  { label: "Jolpica", href: "https://github.com/jolpica/jolpica-f1" },
  { label: "OpenF1", href: "https://openf1.org" },
  { label: "FastF1", href: "https://github.com/theOehrly/Fast-F1" },
  { label: "CC BY-NC-SA 4.0", href: "https://creativecommons.org/licenses/by-nc-sa/4.0/" },
] as const;

/**
 * Disclaimer and data credits, required by the sources' licenses (DESIGN.md, The shell: Barlow 13px, muted). The
 * homepage says them in one line along the map's foot.
 */
export function SiteFooter() {
  return usePathname() === "/" ? <HomeCredit /> : <SiteCredits />;
}

/** The homepage's data in one line; the map outlines' licences are a link away, and every other page spells them out. */
function HomeCredit() {
  const links = [
    { label: "Jolpica F1", href: CREDITS[0].href },
    { label: "CC BY-NC-SA 4.0", href: CREDITS[3].href },
    { label: "Data and map credits", href: "https://github.com/joythishreddye/pitwall/blob/main/DATA_LICENSE.md" },
  ].map(({ label, href }) => (
    <a
      key={href}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-map-line underline-offset-2 hover:text-map-ink"
    >
      {label}
    </a>
  ));
  return (
    <footer
      data-shell=""
      className="relative z-3 px-[clamp(16px,3vw,44px)] pb-3.5 font-body text-[13px] text-map-soft [-webkit-text-stroke:5px_var(--color-map-chalk)] [paint-order:stroke_fill] max-[759.98px]:pt-3.5"
    >
      Unofficial fan project, not affiliated with Formula 1. Results: {links[0]} ({links[1]}). {links[2]}.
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
