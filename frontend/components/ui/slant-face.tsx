import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A slanted control's face (DESIGN.md: controls get slanted ends). The fill sits on this clipped span, so the link
 * or button around it stays unclipped and shows its focus ring: clip-path clips an outline too. The control sets
 * --slant and `group`; hover and disabled fills go on `className` as group-hover: and group-disabled:.
 * `outline` draws a 1px control-rule edge around the fill (the outline button).
 */
export function SlantFace({
  className,
  outline,
  children,
}: {
  className?: string;
  outline?: boolean;
  children: ReactNode;
}) {
  const face = <span className={cn("slant flex h-full w-full items-center", className)}>{children}</span>;
  if (!outline) return face;
  return <span className="slant flex h-full w-full bg-pw-control-rule p-px">{face}</span>;
}
