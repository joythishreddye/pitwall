"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SlantFace } from "@/components/ui/slant-face";
import { getTeamDarkHexColor, getTeamHexColor } from "@/lib/constants/teams";
import { useCountdown } from "@/lib/hooks/use-countdown";
import { ASK_BOX_ID, countdownBoxes } from "@/lib/home";
import { cn } from "@/lib/utils";

// The homepage's small parts in the new look (DESIGN.md, option A): slanted tags and buttons, square panels, face
// tiles on their team's gradient, the countdown's boxes.

/** A filled red tag with slanted ends: RACE RESULT, RACE WEEK, CHAMPION (16px 700 italic). */
export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "slant inline-flex h-8 items-center bg-pw-red px-4 font-display text-[16px] font-bold italic tracking-[0.1em] text-pw-strong [--slant:8px]",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * A square panel opening with a 1px rule and its title (20px italic 700) beside a muted subtitle (14px 600). Its
 * footer stays at its foot when the page stretches it to end level with the column beside it.
 */
export function Panel({
  title,
  subtitle,
  titleId,
  children,
  footer,
  className,
  id,
}: {
  title: string;
  subtitle?: string | null;
  titleId: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** A jump target (#weekend). */
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cn("flex flex-col border border-pw-rule bg-pw-panel", className)}
    >
      <div className="flex min-h-[60px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-pw-rule px-4 py-2 md:px-6">
        <h2
          id={titleId}
          className="font-display text-[17px] font-bold italic tracking-[0.06em] text-pw-text md:text-[20px]"
        >
          {title}
        </h2>
        {subtitle && (
          <p className="font-display text-[13px] font-semibold tracking-[0.08em] text-pw-muted md:text-[14px]">
            {subtitle}
          </p>
        )}
      </div>
      {children}
      {footer}
    </section>
  );
}

/** The link at a panel's foot: FULL STANDINGS → (56px tall), held there when the panel is stretched. */
export function PanelLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="mt-auto flex min-h-14 cursor-pointer items-center justify-between border-t border-pw-rule px-4 font-display text-[16px] font-bold italic tracking-[0.08em] text-pw-text transition-colors duration-100 ease-out hover:bg-pw-hover md:px-6"
    >
      {children}
      <ArrowRight aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
    </Link>
  );
}

/**
 * The hero's buttons: a filled white one and an outline one (a 1px control-rule edge), 48px tall with slanted
 * ends. The slanted face carries the fill (SlantFace), so the link keeps its focus ring.
 */
export function HeroButton({
  href,
  children,
  filled,
}: {
  href: string;
  children: ReactNode;
  filled?: boolean;
}) {
  const className = cn(
    "group inline-flex h-12 cursor-pointer font-display text-[17px] font-bold italic tracking-[0.06em] [--slant:10px]",
    filled ? "text-pw-ground" : "text-pw-strong",
  );
  const face = (
    <SlantFace
      outline={!filled}
      className={cn(
        "gap-2 px-6 transition-colors duration-100 ease-out",
        filled ? "bg-pw-strong group-hover:bg-pw-secondary" : "bg-pw-ground group-hover:bg-pw-raised",
      )}
    >
      {children}
    </SlantFace>
  );
  // A jump within the page (#ask, #weekend) is a plain anchor; a page is a Link
  if (href.startsWith("#")) {
    return (
      <a href={href} className={className} onClick={href === `#${ASK_BOX_ID}` ? focusAskBox : undefined}>
        {face}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {face}
    </Link>
  );
}

/**
 * A jump to the question box (#ask) also puts the cursor in its input, so a question can be typed at once. The browser
 * jumps first (its scroll, the URL and its own focus handling), then the input takes focus without scrolling again. A
 * click that opens a new tab or window stays the browser's.
 */
function focusAskBox(e: MouseEvent<HTMLAnchorElement>) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  requestAnimationFrame(() => {
    document.getElementById(ASK_BOX_ID)?.querySelector("input")?.focus({ preventScroll: true });
  });
}

/** The face tile's team gradient (160deg, the team colour to its dark end), or a plain raised tile. */
export function teamGradient(teamId: string | null | undefined): string | undefined {
  if (!teamId) return undefined;
  return `linear-gradient(160deg, ${getTeamHexColor(teamId)} 0%, ${getTeamDarkHexColor(teamId)} 100%)`;
}

/**
 * A driver's face on his team's gradient: his photo, or his code when there's none or it fails to load (never a
 * broken-image icon). Only the link that failed is given up on, so a newer briefing's link gets tried. Decorative:
 * the text beside it names the driver.
 */
export function Face({
  code,
  headshotUrl,
  teamId,
  size,
  className,
}: {
  code: string;
  headshotUrl: string | null;
  teamId: string | null;
  size: number;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const photo = headshotUrl && headshotUrl !== failedUrl ? headshotUrl : null;
  return (
    <span
      aria-hidden="true"
      data-face={code}
      className={cn(
        "relative inline-flex shrink-0 items-end justify-center overflow-hidden border border-pw-rule bg-pw-raised-2",
        className,
      )}
      style={{ width: size, height: size, backgroundImage: teamGradient(teamId) }}
    >
      {photo ? (
        // A plain img: the photo links are on F1's media host, and a failed one falls back to the code
        <img
          src={photo}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          className="h-full w-full object-cover object-top"
          onError={() => setFailedUrl(photo)}
        />
      ) : (
        <span className="mb-1 bg-pw-ground px-1 font-display text-[13px] font-bold leading-[18px] tracking-[0.04em] text-pw-text">
          {code}
        </span>
      )}
    </span>
  );
}

const BOX_LABELS = ["DAYS", "HRS", "MIN", "SEC"] as const;

/**
 * LIGHTS OUT IN over four boxes (days, hours, minutes, seconds), ticking each second on the page's own clock to an
 * instant ("2026-12-06T13:00:00Z"). `large` is the race week hero's size; the next race panel's is smaller. Phones
 * get narrower boxes, so all four fit at 360px (the hero's 4 × 72 + 3 × 8 = 312, the panel's 4 × 64 + 24 = 280).
 */
export function CountdownBoxes({ start, large }: { start: string; large?: boolean }) {
  // The hook takes the instant's date and its zoned time
  const [date, time] = start.split("T");
  const left = useCountdown(date, time);
  const boxes = countdownBoxes(left);
  return (
    <div className="flex flex-col gap-2">
      <p className="font-display text-[15px] font-bold tracking-[0.12em] text-pw-red-text">LIGHTS OUT IN</p>
      <div role="timer" aria-label="Time to the race" className="flex gap-2">
        {boxes.map((value, i) => (
          <span
            key={BOX_LABELS[i]}
            className={cn(
              "flex flex-col items-center justify-center border border-pw-rule",
              large
                ? "h-[84px] w-[72px] bg-pw-panel md:h-[96px] md:w-[104px]"
                : "h-[68px] w-16 bg-pw-ground md:h-[72px] md:w-[76px]",
            )}
          >
            <span
              data-value
              className={cn(
                "font-num font-extrabold leading-none text-pw-strong",
                large ? "text-[40px] md:text-[48px]" : "text-[36px]",
              )}
            >
              {value}
            </span>
            <span className="mt-1 font-display text-[13px] font-semibold tracking-[0.1em] text-pw-muted">
              {BOX_LABELS[i]}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** A label written in capitals in the source (DESIGN.md: no text-transform on prose). */
export function caps(text: string): string {
  return text.toUpperCase();
}
