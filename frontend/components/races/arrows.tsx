/** The page's three arrows, drawn a little larger in their box than an icon set's. */
const Arrow = ({ d, strokeWidth, className }: { d: string; strokeWidth: number; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
    <path d={d} />
  </svg>
);

/** To a race's own page */
export const Out = ({ className }: { className?: string }) => <Arrow d="M5 19 19 5M5 5H19V19" strokeWidth={1.8} className={className} />;
export const Down = ({ className }: { className?: string }) => <Arrow d="M12 3V21M4.5 13.5 12 21 19.5 13.5" strokeWidth={1.9} className={className} />;
export const Up = ({ className }: { className?: string }) => <Arrow d="M12 21V3M4.5 10.5 12 3 19.5 10.5" strokeWidth={1.9} className={className} />;
