"use client";

import dynamic from "next/dynamic";
import Link from "next/link";

export interface BareWords {
  headline: string;
  line: string;
  /** What stands under the line (a way to try again) */
  children?: React.ReactNode;
}

const PAGES = [
  { href: "/", label: "Homepage" },
  { href: "/races", label: "Races" },
  { href: "/standings", label: "Standings" },
  { href: "/drivers", label: "Drivers" },
] as const;

function Links() {
  return (
    <nav aria-label="Other pages" className="grid grid-cols-2 gap-x-6">
      {PAGES.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          className="flex min-h-11 items-center border-t border-map-line font-display text-[20px] font-semibold hover:underline hover:underline-offset-4"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** The same words with no flag, for when the flag can't be fetched either: a dropped connection breaks pages too. */
function PlainPage({ headline, line, links, children }: BareWords & { links: React.ReactNode }) {
  return (
    <div data-light="" className="flex flex-col gap-4 px-4 py-10 font-body text-map-ink min-[760px]:px-[clamp(16px,3vw,44px)]">
      <h1 className="font-display text-[clamp(40px,6vw,96px)] leading-none font-bold">{headline}</h1>
      <p className="text-[17px] font-medium text-map-soft">{line}</p>
      {children}
      {links}
    </div>
  );
}

/** How long the words wait for their flag: a stalled connection never answers. */
const FLAG_MS = 3000;

// The page that isn't there and the page that broke go out with every other page, so the flag they stand under is
// fetched only when one of them shows
const FlagPage = dynamic(() =>
  Promise.race([
    import("@/components/race/bare-page").then(
      (m) => m.BarePage,
      () => PlainPage,
    ),
    new Promise<typeof PlainPage>((resolve) => setTimeout(() => resolve(PlainPage), FLAG_MS)),
  ]),
);

/** A page with nothing to show but why, and where to go from here. */
export function BarePage({ headline, line, children }: BareWords) {
  return (
    <FlagPage headline={headline} line={line} links={<Links />}>
      {children}
    </FlagPage>
  );
}
