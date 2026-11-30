"use client";

import { useState } from "react";
import { getTeamHexColor } from "@/lib/constants/teams";
import { cn } from "@/lib/utils";
import type { Face } from "@/lib/schemas/briefing";

interface FaceTileProps {
  face: Face;
  /** The tile's side in px. */
  size?: number;
  className?: string;
}

/**
 * A driver's face: his photo on a team-colour gradient, or his code on it when there's no photo or the
 * photo fails to load (never a broken-image icon). Only the link that failed is given up on, so a newer
 * briefing's link for the same driver gets tried. Decorative: the text beside it names the driver.
 */
export function FaceTile({ face, size = 40, className }: FaceTileProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const team = face.teamId ? getTeamHexColor(face.teamId) : null;
  const photo = face.headshotUrl && face.headshotUrl !== failedUrl ? face.headshotUrl : null;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex shrink-0 items-end justify-center overflow-hidden border border-f1-grid bg-f1-dark-3",
        className,
      )}
      style={{
        width: size,
        height: size,
        backgroundImage: team ? `linear-gradient(160deg, ${team} 0%, transparent 80%)` : undefined,
      }}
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
        <span className="mb-0.5 bg-f1-dark px-1 font-data text-[11px] font-semibold leading-4 text-f1-text">
          {face.code}
        </span>
      )}
    </span>
  );
}
