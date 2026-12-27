"use client";

import type { BareWords } from "@/components/bare-page";
import { Fold, LOWER } from "./fold";
import { Star } from "./star";
import { Words } from "./words";

const nothing = () => {};

/** A page with nothing to show but why: the race page's flag with no race on it, the words, and where to go from here. */
export function BarePage({ headline, line, links, children }: BareWords & { links: React.ReactNode }) {
  return (
    <div data-light="" id="top" className="font-body text-map-ink">
      <Fold race={null} label={headline}>
        <Star drawing={null} onLap={nothing} />
        <div className={LOWER}>
          <Words name={null} headline={headline} line={line} said={null} onHide={nothing}>
            {children}
          </Words>
          {links}
        </div>
      </Fold>
    </div>
  );
}
