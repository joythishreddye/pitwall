"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { CURRENT_SEASON } from "@/lib/constants/season";
import { useRaceDetail } from "@/lib/hooks/use-races";
import { cn } from "@/lib/utils";

// Map of path segment → display label
const SEGMENT_LABELS: Record<string, string> = {
  "": "Home",
  standings: "Standings",
  races: "Races",
  drivers: "Drivers",
  predictions: "Predictions",
  dashboard: "Live Dashboard",
  chat: "Chat",
  academy: "Academy",
};

interface Crumb {
  label: string;
  href: string;
}

/** The race id in a race page's path (/races/193), parsed as the page parses it; NaN anywhere else */
function raceIdOf(pathname: string): number {
  const m = /^\/races\/([^/]+)$/.exec(pathname);
  return m ? Number(m[1]) : NaN;
}

/** `raceName` labels a race page's last crumb, which showed its id ("194"); "Race" until the name is in. */
function buildBreadcrumbs(pathname: string, raceName?: string): Crumb[] {
  if (pathname === "/") return [{ label: "Home", href: "/" }];

  const segments = pathname.split("/").filter(Boolean);
  const crumbs: Crumb[] = [{ label: "Home", href: "/" }];

  segments.forEach((seg, i) => {
    const href = "/" + segments.slice(0, i + 1).join("/");
    // Use label map for known segments, a race's name for its id, otherwise title-case the segment (a driver's ref
    // like max_verstappen reads MAX VERSTAPPEN)
    const isRace = i === 1 && segments[0] === "races";
    const label =
      // own labels only (/drivers/constructor would find Object's constructor and throw on toUpperCase)
      (Object.hasOwn(SEGMENT_LABELS, seg) ? SEGMENT_LABELS[seg] : undefined) ??
      (isRace
        ? (raceName ?? "Race")
        : seg.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
    crumbs.push({ label, href });
  });

  return crumbs;
}

export function Topbar() {
  const pathname = usePathname();
  // the name the race page loaded; asking itself, the topbar retried a failed load on the page's mount, so the page
  // never said it couldn't load (race-load.spec.ts)
  const { data: race } = useRaceDetail(raceIdOf(pathname), false);
  const crumbs = buildBreadcrumbs(pathname, race?.name);

  return (
    <header className="sticky top-0 z-10 flex items-center justify-between h-10 px-4 border-b border-f1-grid bg-f1-dark">
      {/* Breadcrumb */}
      {/* min-w-0 down to the last crumb, so a long race name ends in "…" rather than running off a phone; the crumbs
          before it keep their width */}
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex items-center gap-1 min-w-0">
          {crumbs.map((crumb, i) => {
            const isLast = i === crumbs.length - 1;
            return (
              <li key={crumb.href} className={cn("flex items-center gap-1", isLast ? "min-w-0" : "shrink-0")}>
                {i > 0 && (
                  <ChevronRight className="h-3 w-3 text-f1-muted/50 shrink-0" aria-hidden />
                )}
                {isLast ? (
                  <span
                    className="text-xs font-data text-f1-text tracking-wide truncate"
                    aria-current="page"
                  >
                    {crumb.label.toUpperCase()}
                  </span>
                ) : (
                  <Link
                    href={crumb.href}
                    className={cn(
                      "text-xs font-data text-f1-muted tracking-wide transition-colors duration-100 hover:text-f1-text cursor-pointer",
                      i === 0 && "text-f1-muted"
                    )}
                  >
                    {crumb.label.toUpperCase()}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Season indicator: no pulsing dot, which would read as LIVE (DESIGN.md) */}
      <div className="flex items-center gap-3">
        <span className="hidden sm:inline text-[11px] font-data text-f1-muted tracking-widest uppercase">
          {CURRENT_SEASON} Season
        </span>
      </div>
    </header>
  );
}
