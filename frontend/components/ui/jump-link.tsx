"use client";

import type { ComponentProps } from "react";

/** Long enough for any browser to have made the jump */
const JUMPED_MS = 300;

/**
 * A link to another part of the page, which the browser's Back can come back to.
 *
 * The browser makes the jump itself, so the keyboard goes on from there. But the entry it adds to the history has none of
 * the router's notes, and the router passes over one without them: Back to it from another page would change the address
 * and leave that page on screen. So the entry gets the notes of the one before it, which are this same page's.
 */
export function JumpLink({ href, ...props }: Omit<ComponentProps<"a">, "href" | "onClick"> & { href: `#${string}` }) {
  const keepNotes = () => {
    const notes: unknown = window.history.state;
    const put = () => {
      if (window.history.state === null) window.history.replaceState(notes, "");
    };
    const jumped = new AbortController();
    window.addEventListener("hashchange", put, { once: true, signal: jumped.signal });
    // A jump to the part the address names already makes a new entry too, and no hashchange
    window.setTimeout(put);
    window.setTimeout(() => {
      put();
      jumped.abort();
    }, JUMPED_MS);
  };
  return <a {...props} href={href} onClick={keepNotes} />;
}
