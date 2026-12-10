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

## Design skills (added 2026-12-09; where each came from: `.claude/skills/SOURCES.md`)
- **DESIGN.md wins over every design skill.** Impeccable's `document`, `init` and `extract`, and any redesign, write
  DESIGN.md or PRODUCT.md: show Joythish the change first, and never overwrite DESIGN.md without his OK.
- **Impeccable runs without its engine here.** Skip every `scripts/impeccable` step (context, detect, shot, live,
  live-server, critique-storage) and take its "launcher unavailable" path: read DESIGN.md directly. Never run
  `npx impeccable` (install, login, update), and don't offer an Impeccable account.
- **Rendered evidence comes from captures that already exist:** the e2e baselines in `frontend/e2e/*-snapshots/` or
  a verify-outcome run's screenshots. Never start a dev server or a browser for a design skill without his OK.
- **Vercel's react-best-practices gives way to `frontend.md`** and the React Compiler lint rules ESLint enforces (no
  refs read during render, no synchronous setState in effects).
- **web-design-guidelines reads code;** it doesn't replace verify-outcome.
- **Playground pages go in the session's scratchpad,** never in the repo.
- Never add Vercel's deploy-to-vercel, vercel-cli-with-tokens or vercel-optimize.
