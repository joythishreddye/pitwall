"use client";

import { type MouseEvent, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu, Mic, Radio, X } from "lucide-react";
import { SlantFace } from "@/components/ui/slant-face";
import { ASK_BOX_ID } from "@/lib/home";
import { cn } from "@/lib/utils";

// The top bar (DESIGN.md, The shell): the wordmark, 7 items and the red ASK THE ENGINEER button, which replaces the
// old Chat item. Where the full bar doesn't fit (phones and tablets, below 1100px: it needs 1080px with its gutters,
// measured Dec 2), a phone bar takes its place: the wordmark, a Menu button holding the 7 items, and a red ASK button.
const NAV_ITEMS = [
  { href: "/", label: "HOME" },
  { href: "/standings", label: "STANDINGS" },
  { href: "/races", label: "RACES" },
  { href: "/drivers", label: "DRIVERS" },
  { href: "/predictions", label: "PREDICTIONS" },
  // A link to the Live page, not a status label (DESIGN.md, Don't)
  { href: "/live", label: "LIVE" },
  { href: "/academy", label: "ACADEMY" },
] as const;

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** The engineer: the question box on the homepage, the chat page anywhere else. */
function askHref(pathname: string): string {
  return pathname === "/" ? `#${ASK_BOX_ID}` : "/chat";
}

function Wordmark({ small }: { small?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="PitWall home"
      className="flex h-11 shrink-0 cursor-pointer items-center gap-3 text-pw-text"
    >
      <span
        aria-hidden="true"
        className={cn(
          "slant flex items-center justify-center bg-pw-red",
          small ? "h-[27px] w-9 [--slant:7px]" : "h-[30px] w-10 [--slant:8px]",
        )}
      >
        <Radio className="h-[18px] w-[18px] text-pw-on-red" strokeWidth={2.2} />
      </span>
      <span
        className={cn(
          "font-display font-extrabold italic tracking-[0.02em]",
          small ? "text-[24px]" : "text-[28px]",
        )}
      >
        PITWALL
      </span>
    </Link>
  );
}

function AskButton({ pathname, short }: { pathname: string; short?: boolean }) {
  const router = useRouter();
  const href = askHref(pathname);
  // On the homepage the full bar's ASK is an outline button: it jumps to the ask box, whose red Ask is the page's one
  // red control (DESIGN.md, The shell). The phone bar's short ASK stays red everywhere
  const quiet = href.startsWith("#") && !short;
  const props = {
    href,
    "aria-label": short ? "Ask the engineer" : undefined,
    className: cn(
      "group flex h-11 shrink-0 cursor-pointer font-display text-[18px] font-bold italic tracking-[0.05em]",
      quiet ? "text-pw-strong" : "text-pw-on-red",
      short ? "[--slant:9px]" : "[--slant:10px]",
    ),
  };
  // The face carries the slant, so the link keeps its focus ring
  const face = (
    <SlantFace
      outline={quiet}
      className={cn(
        "gap-2.5",
        quiet ? "bg-pw-panel transition-colors duration-100 ease-out group-hover:bg-pw-hover" : "bg-pw-red",
        short ? "px-[18px]" : "px-6",
      )}
    >
      <Mic className={cn("h-[18px] w-[18px]", quiet && "text-pw-red-text")} strokeWidth={2.2} aria-hidden="true" />
      {short ? "ASK" : "ASK THE ENGINEER"}
    </SlantFace>
  );
  // The homepage's question box is a jump within the page; the chat is a page, reached without a reload
  return href.startsWith("#") ? (
    <a {...props} onClick={(e) => toChatWithoutBox(e, router)}>
      {face}
    </a>
  ) : (
    <Link {...props}>{face}</Link>
  );
}

/**
 * On the homepage ASK brings the question box into view and puts the cursor in its field, ready to type (a jump alone
 * moved nothing on a laptop, where the box is already on screen). While the briefing is loading or down, the homepage
 * holds no question box, so ASK opens the chat instead.
 */
function toChatWithoutBox(e: MouseEvent<HTMLAnchorElement>, router: ReturnType<typeof useRouter>) {
  // A click that opens a new tab or window stays the browser's
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const box = document.getElementById(ASK_BOX_ID);
  if (!box) {
    router.push("/chat");
    return;
  }
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  box.querySelector<HTMLElement>("textarea, input")?.focus({ preventScroll: true });
}

export function SiteHeader() {
  const pathname = usePathname();
  // The full bar's items are spaced by their own padding on the homepage only (DESIGN.md, The homepage); every other
  // page keeps the shell's nav till its own redesign
  const padded = pathname === "/";
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuId = useId();
  // The menu belongs to the page it was opened on, so moving to another page closes it without an effect
  const open = menuFor === pathname;

  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);

  // Escape closes the open menu. From one of its links, focus goes back to the Menu button: the links unmount, and
  // focus would otherwise drop to the top of the page
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menu.current?.contains(document.activeElement)) menuButton.current?.focus();
      setMenuFor(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    // data-shell: the homepage turns the top bar light (globals.css)
    <header data-shell="" className="border-b border-pw-rule bg-pw-ground font-body">
      {/* The full bar */}
      <div className="mx-auto hidden h-16 w-full max-w-[1440px] items-center gap-10 px-10 min-[1100px]:flex">
        <Wordmark />
        {/* On the homepage the space between the items is each link's own padding, so every gap is the same (HOME and
            LIVE, centred in 44px boxes, once widened theirs by up to 6.5px) and every link is still a 44px target; the
            nav's negative margin keeps 40px between the wordmark and HOME, and the underline spans the words, not the
            padding. Elsewhere the items are 44px boxes 28px apart, the underline across the box */}
        <nav aria-label="Main" className={cn("flex h-full items-stretch", padded ? "-mx-3.5" : "gap-7")}>
          {NAV_ITEMS.map(({ href, label }) => {
            const active = isActive(pathname, href);
            const underline = active ? "border-pw-red" : "border-transparent";
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex cursor-pointer font-display text-[17px] font-semibold tracking-[0.07em] transition-colors duration-100 ease-out",
                  padded ? "px-3.5" : ["min-w-11 items-center justify-center border-b-[3px] pt-[3px]", underline],
                  active ? "text-pw-strong" : "text-pw-muted hover:text-pw-strong",
                )}
              >
                {padded ? (
                  <span className={cn("flex items-center border-b-[3px] pt-[3px]", underline)}>{label}</span>
                ) : (
                  label
                )}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto">
          <AskButton pathname={pathname} />
        </div>
      </div>

      {/* The phone bar: also tablets, where the full bar doesn't fit; from 768px it takes the page's 40px gutter */}
      <div className="flex h-[60px] items-center gap-2 px-4 md:px-10 min-[1100px]:hidden">
        <Wordmark small />
        <button
          ref={menuButton}
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setMenuFor(open ? null : pathname)}
          className="ml-auto flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center border border-pw-control-rule bg-pw-panel text-pw-text transition-colors duration-100 ease-out hover:bg-pw-hover"
        >
          {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
        <AskButton pathname={pathname} short />
      </div>
      {open && (
        <nav
          ref={menu}
          id={menuId}
          aria-label="Menu"
          className="border-t border-pw-rule bg-pw-ground min-[1100px]:hidden"
        >
          <ul className="flex flex-col py-2">
            {NAV_ITEMS.map(({ href, label }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMenuFor(null)}
                    className={cn(
                      "flex min-h-12 cursor-pointer items-center border-l-[3px] px-[13px] md:px-[37px] font-display text-[18px] font-semibold tracking-[0.07em] transition-colors duration-100 ease-out",
                      active
                        ? "border-pw-red text-pw-strong"
                        : "border-transparent text-pw-muted hover:bg-pw-hover hover:text-pw-strong",
                    )}
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </header>
  );
}
