"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSayItBroke } from "@/lib/hooks/use-broken-page";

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
  { href: "/academy", label: "Academy" },
] as const;

/** Four pages to go to, never the one that broke: a link to the page you're on goes nowhere. */
function Links() {
  const here = usePathname();
  return (
    <nav aria-label="Other pages" className="grid grid-cols-2 gap-x-6">
      {PAGES.filter(({ href }) => href !== here).slice(0, 4).map(({ href, label }) => (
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

// The page that isn't there and the page that broke go out with every other page, so the flag they stand under is
// fetched only when one of them shows
const flag = () => import("@/components/race/bare-page").then((m) => m.BarePage);

// The server's answer has the flag in it already, and stays up until the flag's code comes
const FlagPage = dynamic(() => flag().catch(() => PlainPage));

/** An address with no page: why, and where to go from here. */
export function MissingPage(words: BareWords) {
  return <FlagPage {...words} links={<Links />} />;
}

/** How long the words wait for their flag: a stalled connection never answers. */
const FLAG_MS = 3000;

/** A page that broke. It asks for the flag each time, so a moment without a connection doesn't lose it for the whole visit. */
export function BrokenPage(words: BareWords) {
  useSayItBroke();
  const [Page, setPage] = useState<typeof PlainPage | null>(null);
  useEffect(() => {
    let waiting = true;
    const show = (page: typeof PlainPage) => {
      if (waiting) setPage(() => page);
      waiting = false;
    };
    const late = setTimeout(() => show(PlainPage), FLAG_MS);
    flag().then(show, () => show(PlainPage));
    return () => {
      waiting = false;
      clearTimeout(late);
    };
  }, []);
  // Light from the first moment, before there's anything on it
  return Page ? <Page {...words} links={<Links />} /> : <div data-light="" />;
}
