"use client";

import { useEffect } from "react";

/** The page's mark while the visitor moves focus with Tab (globals.css, Focus ring, rule 4). */
export const TAB_FOCUS_ATTR = "data-tab-focus";

/**
 * Marks the page from a Tab press until the next pointer press, so a text box shows the focus ring when Tab reaches
 * it but not when it's clicked or tapped. Other controls need no mark: browsers already keep their ring for the
 * keyboard. Only Tab sets it, so typing into a clicked box (arrows, letters) never brings the ring up.
 */
export function TabFocus() {
  useEffect(() => {
    const root = document.documentElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") root.setAttribute(TAB_FOCUS_ATTR, "");
    };
    const onPointer = () => root.removeAttribute(TAB_FOCUS_ATTR);
    // Capture, so a handler that stops the event can't hide it
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
      root.removeAttribute(TAB_FOCUS_ATTR);
    };
  }, []);
  return null;
}
