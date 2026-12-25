"use client";

import { useLayoutEffect, useRef } from "react";
import type { CircuitPath } from "@/lib/constants/circuits";

/** The contours round the outline, widest first, then the line itself, in the outline's own 500-unit box. */
const RINGS = [
  ["var(--color-map-line)", 45],
  ["var(--color-map-chalk)", 37],
  ["var(--color-map-line)", 27],
  ["var(--color-map-chalk)", 19],
  ["var(--color-map-ink)", 10],
] as const;

/** The circuit as a small map: its outline with two contours, laid on its side when that fills the space better. */
export function CircuitMark({ circuit, className }: { circuit: CircuitPath; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const el = svg.current;
    const g = el?.querySelector("g");
    const path = el?.querySelector("path");
    if (!el || !g || !path) return;
    const b = path.getBBox();
    const lying = b.height > b.width * 1.05;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    if (lying) g.setAttribute("transform", `rotate(-90 ${cx} ${cy})`);
    else g.removeAttribute("transform");
    const [w, h] = lying ? [b.height, b.width] : [b.width, b.height];
    el.setAttribute("viewBox", `${cx - w / 2 - 26} ${cy - h / 2 - 26} ${w + 52} ${h + 52}`);
  }, [circuit]);
  return (
    <svg ref={svg} viewBox={circuit.viewBox} className={className} aria-hidden="true">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        {RINGS.map(([colour, width]) => (
          <path key={width} d={circuit.d} stroke={colour} strokeWidth={width} />
        ))}
      </g>
    </svg>
  );
}
