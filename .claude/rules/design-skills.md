# Design skills (added 2026-12-09; where each came from: `.claude/skills/SOURCES.md`)

No `paths` on purpose: these load in every session, since Impeccable's `init` and `document` write files at the
repo root before any frontend file is read.

- **DESIGN.md wins over every design skill,** including the lines Impeccable's `craft-floor.md` marks as bans: the
  hero's slanted tag and meta line above the name, and ROUND n OF n above the next race, come from DESIGN.md and
  stay. Impeccable's `document`, `init` and `extract`, and any redesign, write DESIGN.md, PRODUCT.md or
  `.impeccable/`: never write or change DESIGN.md or PRODUCT.md, or add or change `.impeccable/` files, without his OK,
  even when a question goes unanswered (an away run parks it instead).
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
