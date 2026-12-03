---
paths:
  - "frontend/**/*.{ts,tsx,css}"
---

# Design: read DESIGN.md first

`DESIGN.md` at the repo root is PitWall's one design source: tokens, do's and don'ts, motion, the shell and the
known departures. Read it before changing anything a visitor sees. It replaced this file and
`frontend/design-system/MASTER.md` on 2026-11-25; where anything else disagrees, DESIGN.md wins.

The rules broken most often (DESIGN.md has the reasons):
- no text under 13px on desktop and tablet, or 12px on a phone (the pages not rebuilt yet keep their 11px: DESIGN.md,
  Known departures); small red text is `text-pw-red-text` (`text-f1-red-text` on the old pages), never the red fill;
- no LIVE label or pulsing dot outside a session;
- text is settled (no fade-in or count-up still running) within 400ms of appearing;
- Tailwind tokens only (`pw-*`, `font-display`, `font-body` and `font-num` in the new look), never raw hex; team
  colours from `lib/constants/teams.ts`;
- GSAP only inside `useGSAP` with a scope ref; don't add Motion page transitions.
- a slanted link or button puts `slant` on its face (`components/ui/slant-face.tsx`), never on itself: clip-path clips the
  focus ring too (e2e/shell.spec.ts checks no control on the homepage is clipped).
