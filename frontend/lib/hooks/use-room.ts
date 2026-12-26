"use client";

import { useEffect, useState, type RefObject } from "react";

/** The room a box has, and the window's width as the page's styles count it; null until the page is up in the browser. */
export interface Room {
  width: number;
  height: number;
  window: number;
}

/**
 * The width the styles' breakpoints go by. Safari leaves the scrollbar out of it, so in a window just over a breakpoint the
 * styles are on one side of it and window.innerWidth on the other.
 */
export function stylesWidth(inner: number, matches: (query: string) => boolean): number {
  for (let width = inner; width > inner - 30; width--) if (matches(`(min-width: ${width}px)`)) return width;
  return inner;
}

/** Reads a box's room, again when it changes size and when a font arrives (words are measured to fit it). */
export function useRoom(box: RefObject<HTMLElement | null>): Room | null {
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setRoom({ width: el.clientWidth, height: el.clientHeight, window: stylesWidth(window.innerWidth, (query) => window.matchMedia(query).matches) });
    const watch = new ResizeObserver(read);
    watch.observe(el);
    document.fonts.addEventListener("loadingdone", read);
    return () => {
      watch.disconnect();
      document.fonts.removeEventListener("loadingdone", read);
    };
  }, [box]);
  return room;
}
