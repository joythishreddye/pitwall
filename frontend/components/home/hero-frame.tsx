"use client";

import { useState, type ReactNode } from "react";
import { heroPhotoSrcSet } from "@/lib/home";
import { cn } from "@/lib/utils";

/**
 * The hero's frame (DESIGN.md, The homepage): on the right a slab of the story's colour (52% wide, a diagonal
 * clip, the colour fading to clear, thin white stripes at 7%), the driver photo fading into the ground, and at most
 * one outlined numeral. From 1200px the words sit beside the slab; below that the slab is a 250px band over them,
 * as on the phone board, so text never sits on the colour.
 */
export function HeroFrame({
  labelledBy,
  from,
  to,
  numeral,
  photo,
  art,
  children,
}: {
  labelledBy: string;
  /** The slab's colour and its dark end (a hex or a var()): the team's, or race week's red. */
  from: string;
  to: string;
  /** The winner's or champion's outlined 1. */
  numeral?: boolean;
  photo?: string | null;
  /** Race week's circuit outline, drawn on the slab. */
  art?: ReactNode;
  children: ReactNode;
}) {
  return (
    // A size container, so the words can keep clear of the slab by the hero's own width (the podium's cap)
    <section
      aria-labelledby={labelledBy}
      className="@container relative overflow-hidden border-b border-pw-rule bg-pw-ground"
    >
      {/* Beside the words, from 1200px */}
      <div aria-hidden="true" className="absolute inset-y-0 right-0 hidden w-[52%] min-[1200px]:block">
        <Slab from={from} to={to} numeral={numeral} photo={photo} art={art} wide />
      </div>
      {/* Above them, below 1200px; the band clips the 1's foot, as the section clips the wide one's */}
      <div aria-hidden="true" className="relative h-[250px] overflow-hidden min-[1200px]:hidden">
        <div className="absolute inset-y-0 right-0 w-[80%]">
          <Slab from={from} to={to} numeral={numeral} photo={photo} art={art} />
        </div>
      </div>
      <div className="relative mx-auto w-full max-w-[1440px] px-4 pt-2 pb-10 md:px-10 min-[1200px]:min-h-[620px] min-[1200px]:pt-[72px] min-[1200px]:pb-16">
        <div className="flex max-w-[760px] flex-col items-start">{children}</div>
      </div>
    </section>
  );
}

function Slab({
  from,
  to,
  numeral,
  photo,
  art,
  wide,
}: {
  from: string;
  to: string;
  numeral?: boolean;
  photo?: string | null;
  art?: ReactNode;
  wide?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  // A bigger size that fails falls back to the plain link before the photo is dropped
  const [plainOnly, setPlainOnly] = useState<string | null>(null);
  const shown = photo && photo !== failed ? photo : null;
  const candidates = shown && plainOnly !== shown ? heroPhotoSrcSet(shown) : undefined;
  return (
    <>
      <div
        className="absolute inset-0"
        style={{
          clipPath: "polygon(24% 0, 100% 0, 100% 100%, 0 100%)",
          // The colour at 95%, its dark end at 78% by a third of the way, clear by 88% (the board's slab)
          backgroundImage: `linear-gradient(155deg, color-mix(in srgb, ${from} 95%, transparent) 0%, color-mix(in srgb, ${to} 78%, transparent) 36%, transparent 88%)`,
        }}
      >
        <div className="slab-stripes absolute inset-0" />
      </div>
      {numeral && <OutlinedOne className={cn("absolute", wide ? "right-[6%] -bottom-10 h-[640px]" : "right-[8%] -bottom-6 h-[256px]")} />}
      {art && (
        // Beside the words, the square never starts left of their column's right edge (x=800 up to 1440px: a 40px
        // gutter and 760px). The slab starts 12/13 of its own width from the left, and the square is centred in 85%
        // of what the inset leaves, so its left edge is 99.8% + 0.925 × inset: an inset of at least 865px − 107.9%.
        // That takes over from 18% below about 1320px, shrinking the square there (367px at 1200px instead of 435px).
        <div
          className={cn(
            "absolute inset-0 flex items-center justify-center",
            wide ? "pl-[max(18%,calc(865px_-_107.9%))]" : "pl-[14%]",
          )}
        >
          {/* A square, as the outlines are drawn: up to 520px beside the words, most of the band's height above them */}
          <div className={cn("aspect-square", wide ? "w-[min(520px,85%)]" : "h-[88%]")}>{art}</div>
        </div>
      )}
      {shown && (
        // A plain img: F1's media host; one whose plain link fails too is dropped, leaving the slab
        <img
          // A new img for the plain link: taking the srcset off the same one didn't load it (e2e, Dec 2)
          key={candidates ? "sized" : "plain"}
          src={shown}
          srcSet={candidates}
          // One size rule for both slabs (the hidden one still loads), so the browser fetches one photo
          sizes="(min-width: 1200px) 560px, 240px"
          alt=""
          className={cn(
            "absolute bottom-0 w-auto object-contain object-bottom",
            wide ? "right-[14%] h-[78%]" : "right-[16%] h-[92%]",
          )}
          onError={() => (candidates ? setPlainOnly(shown) : setFailed(shown))}
        />
      )}
      {/* The slab and photo fade into the ground at the foot */}
      <div className={cn("ground-fade absolute inset-x-0 bottom-0", wide ? "h-[110px]" : "h-[72px]")} />
    </>
  );
}

/**
 * The outlined numeral: a condensed italic 1 drawn as a shape (2px white stroke at 20%, no fill), so it's never read
 * as text (DESIGN.md: one per page, on the hero only).
 */
function OutlinedOne({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 380 680" className={cn("overflow-visible text-pw-strong", className)} aria-hidden="true">
      <polygon
        points="270,0 370,0 250,680 140,680 230,170 132,215 150,110"
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.2}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="miter"
      />
    </svg>
  );
}
