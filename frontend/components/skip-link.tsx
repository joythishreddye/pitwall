import { SlantFace } from "@/components/ui/slant-face";

/**
 * The first stop for Tab: a jump past the top bar's stops to the page (<main id="main">, app/layout.tsx). Hidden
 * until the keyboard reaches it, then shown over the bar's left end as the hero's filled button (white, slanted; ink
 * on the light homepage, whose colours reach it through data-shell, globals.css).
 */
export function SkipLink() {
  return (
    <div data-shell="" className="absolute top-1.5 left-4 z-50 md:left-10">
      <a
        href="#main"
        className="group sr-only inline-flex cursor-pointer font-display text-[17px] font-bold italic tracking-[0.06em] text-pw-ground [--slant:10px] focus-visible:not-sr-only"
      >
        {/* The face carries the slant, so the link keeps its focus ring */}
        <SlantFace className="min-h-12 whitespace-nowrap bg-pw-strong px-6">SKIP TO CONTENT</SlantFace>
      </a>
    </div>
  );
}
