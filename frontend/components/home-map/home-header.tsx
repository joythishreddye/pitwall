"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Menu, Radio, X } from "lucide-react";

// Five plain links on a laptop, so the map leads the page; the phone's menu holds every page
const LINKS = [
  { href: "/standings", label: "Standings" },
  { href: "/races", label: "Races" },
  { href: "/drivers", label: "Drivers" },
  { href: "/compare", label: "Compare" },
  { href: "/academy", label: "Academy" },
] as const;
const MENU = [
  ...LINKS.slice(0, 4),
  { href: "/predictions", label: "Predictions" },
  { href: "/live", label: "Live" },
  LINKS[4],
] as const;

/**
 * The light pages' top bar: the wordmark and five links, laid straight on the page with no bar
 * of its own. Every other page keeps the shell's (site-header.tsx). Each link and the wordmark reach 44px by padding
 * their row doesn't show.
 */
export function HomeHeader({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);

  // Escape closes the menu. From one of its links the focus goes back to the button: the links unmount, and it would
  // drop to the top of the page
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menu.current?.contains(document.activeElement)) button.current?.focus();
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header
      data-shell=""
      className="relative z-5 flex items-center gap-3 p-4 font-body min-[760px]:gap-8 min-[760px]:px-[clamp(16px,3vw,44px)] min-[760px]:py-[22px]"
    >
      <Link
        href="/"
        aria-label="PitWall home"
        aria-current={pathname === "/" ? "page" : undefined}
        className="-my-[9px] flex min-h-11 items-center gap-2.5 font-display text-[26px] leading-none font-extrabold tracking-[0.01em] text-map-ink"
      >
        <span
          aria-hidden="true"
          className="slant grid h-[26px] w-[34px] place-items-center bg-pw-red text-pw-on-red [--slant:6px]"
        >
          <Radio className="size-4 [&>circle]:fill-current" strokeWidth={2.4} />
        </span>
        PitWall
      </Link>
      <nav aria-label="Main" className="-my-2.5 -mr-2 ml-auto hidden gap-2.5 min-[760px]:flex">
        {LINKS.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-11 items-center px-2 text-[16px] font-medium text-map-soft hover:text-map-ink"
          >
            {label}
          </Link>
        ))}
      </nav>
      <button
        ref={button}
        type="button"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
        className="-my-[9px] -mr-[11px] ml-auto grid size-11 cursor-pointer place-items-center text-map-ink min-[760px]:hidden"
      >
        {open ? (
          <X className="size-[22px]" strokeWidth={2.2} aria-hidden="true" />
        ) : (
          <Menu className="size-[22px]" strokeWidth={2.2} aria-hidden="true" />
        )}
      </button>
      {open ? (
        <nav
          ref={menu}
          id={menuId}
          aria-label="Menu"
          // Over the page, not above it: opening it moves nothing
          className="absolute inset-x-0 top-full border-b border-map-line bg-map-chalk pb-2 min-[760px]:hidden"
        >
          <ul>
            {MENU.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setOpen(false)}
                  className="flex min-h-12 items-center px-4 text-[18px] font-medium text-map-ink"
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
