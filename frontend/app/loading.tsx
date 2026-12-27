"use client";

import { usePathname } from "next/navigation";
import { isLight } from "@/lib/light";

/** A page whose own code is on the way, on that page's own ground. It waits a moment before it says so, so a quick load never flashes it. */
export default function Loading() {
  const light = isLight(usePathname());
  return (
    <p
      role="status"
      data-light={light ? "" : undefined}
      className={`animate-map-wait p-4 font-body text-[17px] font-medium md:p-8 ${light ? "text-map-soft" : "text-pw-muted"}`}
    >
      Loading…
    </p>
  );
}
