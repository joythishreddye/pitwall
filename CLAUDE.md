# PitWall — Your AI Race Engineer

An AI-powered F1 platform that makes Formula 1 accessible to newcomers while giving depth to hardcore fans. Public, non-commercial, MIT-licensed code (data licenses in `DATA_LICENSE.md`).

- **Repo:** https://github.com/joythishreddye/pitwall. **Issues:** `gh issue list`
- **Project state** (the current task, plan, roadmap, decisions and open questions) lives in `.brain/`. It's gitignored, so search skips it: read `.brain/PLAN.md` by path.

## Critical Rules
- Check GitHub issues (`gh issue view <N>`) before starting work
- **In a local session, `git push` asks Joythish every time; Claude decides when to merge to main,** through a pull request once the gates pass (while away mode is on, a merge waits for him too). Joythish reviews the UI and features.
  - Main takes pull requests only: a GitHub ruleset requires both CI checks and has no bypass, Joythish included. Merge with `gh pr merge`.
  - Cloud sessions (claude.ai/code) push only their own `claude/` branch and never merge. Merges happen in the local session, after the gates.
  - A merge to main deploys Vercel, and Render only when it changes `backend/`.
- Use the LLM provider abstraction (`backend/app/llm/base.py`); model ids come from env, never code
- Secrets only in env vars; Render holds production env
- ML models use temporal train/test splits; never leak future data
- Every chat or retrieval code change re-runs `backend/scripts/eval_rag.py` and must not regress the latest recorded run on the same data in `backend/evals/results/` (gold v8). In production mode (vector+intent), no question may go from hit to miss, and hit@5 and MRR@5 may not drop. Other modes are reported, not gated. Last run: 2026-12-12T1856Z, 100% / 0.863 (after review rounds 1 to 3's fixes, no question changed rank or filter against 2026-12-12T0221Z, 1733Z or 1813Z; gold v8, 74 questions: gold v7's 71 plus three story questions, how the champion won, a race named without a year and "last year", read against the file's `asked_on` date; on the docs with the 2026 season page, with the linker's year rules and season-page slot. On v7's 71 questions no rank moved against 2026-12-08T0718Z's 100% / 0.872 but cmp-03's, 2nd to 4th behind the new season page on similarity alone, so 0.869 there; vector+scan, the pipeline with the intent model down: 100% / 0.874). It replayed the intent model's answers recorded in `backend/evals/intent_cache.json` for all 74 questions and asked the classifier none (66 recorded by the 1256Z run, gold v6's four by the 1355Z run, gold v7's new one by a run on its first expected list, 0011Z, not kept, gold v8's three by 0221Z), so a rerun asks the classifier none: compare a change with `--intent-cache evals/intent_cache.json`, so both runs score the same classifier answers and spend no Groq tokens (the free tier's 200k a day is shared with production; on Nov 28 about 80 fresh asks, with production's own use, reached its limit; from Dec 14, 2026 the free tier also caps each model at 100 requests a day, so a fresh re-record of all 74 takes most of the intent model's day: split it across two days, or record in a quiet week). The key is the model id, the prompt and the question: a change to the intent call itself (its parameters or the reasoning effort) records a fresh file, and a results file whose `intent_cache.failed` isn't 0 scored stand-ins.
- Every knowledge ingest re-runs the eval too (`ingest_knowledge.py`, including the one after a data refresh), with a data-update bar.
  - **It passes** if, in production mode (vector+intent), no question goes from hit to miss and hit@5 doesn't drop.
  - **An MRR@5 drop is reported to Joythish, not blocking.** New numbers reorder near-tied pages after most refreshes, and the chat reads all five top chunks for each answer (`backend/app/rag/retriever.py`).
  - **An automated refresh** runs the eval before it swaps the new knowledge in, and swaps only if the bar passes.
- Self-review before committing: security, types, error handling
- The pillar is "Academy". Never call it "F1 Academy" (F1 ACADEMY is a trademark).

## Money (Joythish's limits)
- **Render:** at most $7 a month (Starter, always on). Its one charge without a cap is outbound bandwidth: see the bandwidth guard.
- **HuggingFace:** at most $5 of prepaid credits, with auto-recharge off.
- **Nothing** may cost more than $10 without telling Joythish first. Flag any spend beyond these limits before it happens.
- Ask Joythish before any new paid service. Joythish makes every payment.

## Gates
In order (see `~/.claude/CLAUDE.md`): the project gates, floor, verify-outcome for any change under `frontend/` (`verify.json`), then codex-review (Codex plus the reviewer agent) at task end and before any push.

The project gates, run from the repo root, in the foreground and unpiped:
```bash
(cd backend && source venv/bin/activate && ruff check . && ruff format --check .)
(cd backend && source venv/bin/activate && pytest -q)   # all external services mocked
(cd frontend && pnpm lint)                              # ESLint (must be 0 errors)
(cd frontend && pnpm test)                              # unit tests (vitest) for plain functions under lib/ and the look's code in look/
(cd frontend && node_modules/.bin/tsc --noEmit)         # type-check
(cd frontend && pnpm build)                             # production build
```
Use these exact forms. The parentheses keep each `cd` (and the venv) inside a subshell: Claude Code's shell keeps a successful `cd`, so without them the next line's `cd` fails. `pytest` and `ruff` live in `backend/venv`, so a bare call exits 127. The gate hooks (the save nudge and the gate-failure record) recognize only the command forms in `~/.claude/brain/bin/gate-re.sh`, so another runner or path goes unrecorded.

The UI gate (`python3 ~/.claude/gates/bin/gates.py verify-outcome`, from the repo root) builds with `pnpm build:e2e`, serves with `e2e/serve.mjs` and runs `frontend/e2e/` (Playwright 1.64.1, exact) at 1440, 768 and 390. `DESIGN.md` is the design source it judges against.
- **Pages talk only to the fixture API** (`frontend/e2e/fixture-api.mjs`, saved JSON in `e2e/fixtures/`). A page that calls a path with no fixture gets a 404, a console error and a FAIL: add the fixture, never point the build at production.
- **Baselines** (`e2e/*-snapshots/`, darwin only, so e2e stays out of CI): regenerating needs Joythish's OK, then `(cd frontend && pnpm build:e2e)` and `(cd frontend && npm run e2e -- --update-snapshots=all --workers=1)`, not `pnpm build`. Approving needs a second OK (the verify-outcome skill).
- **After a gate run `.next` holds the fixture build;** `serve.mjs` refuses any other build, and `pnpm build` restores the real one.
- **Claude looks before Joythish does:** `(cd frontend && npm run look)`, without asking. Before a UI change goes to him, it shoots the pages the change touches the way he sees them: motion on, at his window size (about 1910x950), 1440x900 and 390, at 0.5s, 2s and 6s after load and at full length. Look at every shot, read each `.json` beside them (console errors, failed loads, sideways scroll) and fix what a visitor would notice. A change that adds a state or an action to a page adds it to that page's file in `frontend/look/`. The look works like the UI gate: it builds the fixture build (so `.next` holds it afterwards), refuses when another Playwright browser or a server on 3100 or 8100 is up, and stops its server and browser when it ends. Give the Bash call a 15-minute timeout. If a look is cut off and leaves its own `serve.mjs` or `next start` running, stop those by process id before the next look. A server is the look's own only if `ps -o lstart=,tty= -p <pid>` shows it started while that look ran and from no terminal (`??`, as Claude's commands run); any other server on 3100 or 8100 is his (he runs `e2e/serve.mjs` himself to look, from a terminal), so leave it and say the look was refused. A dev server with a browser still needs his OK. Outside photos never show (the fixtures have none and outside hosts are blocked), so when a change touches photos, say in the report that they went unchecked. A screenshot judgment that says it couldn't judge something the change is about isn't a pass for that part: check it in the look's shots and say what you saw in the report. Each look writes to a folder no other look gets, `look-shots/<when its shots began, UTC>/<window size>/` in the OS temp folder ("-2" after the time when another look began in the same second; a relative `LOOK_OUT` replaces `look-shots/`, an absolute one the whole path), and prints it before the first shot; a state with no `.json` there didn't finish. That time comes after the look's build and its server's start, so don't use it to date a leftover server. Why: the UI gate's motion-on shots catch only the entrance and its baselines run with reduced motion, so unless he OKed a capture run, nobody but him saw the settled page as he does, and he found the problems himself (photos not loading Dec 2, the lens over its neighbours Dec 13, the answer moving the map Dec 14).

## Other commands (not gates)
```bash
(cd backend && source venv/bin/activate && python -m uvicorn app.main:app --reload)   # API dev server
(cd frontend && pnpm dev)                                                             # web dev server
(cd backend && source venv/bin/activate && python scripts/seed_database.py --seasons 2026 --skip-fastf1 --standings-every-round)   # Jolpica refresh; the flag re-reads every round's standings, for the points chart
(cd backend && source venv/bin/activate && python scripts/ingest_knowledge.py)        # regenerate docs + re-embed locally
(cd backend && source venv/bin/activate && python scripts/eval_rag.py --intent-cache evals/intent_cache.json)   # retrieval eval (74 Qs, local models, ~8 min; a new or changed question asks Groq once and is recorded)
(cd backend && source venv/bin/activate && python scripts/check_answers.py --runs 2)   # the homepage's 6 questions through the chat's pipeline, each answer checked for its facts, wrong claims, length and headings (evals/answer_checks.json); about 24 Groq requests from production's free tier, never in CI
(cd backend && source venv/bin/activate && python scripts/write_race_answers.py --season 2026 --round 23)   # after each race, once its doc is ingested: the homepage's saved answer for that track (1 to 3 Groq requests a race); read what it wrote before committing. Without it a click on that track only puts the question in the ask box
curl https://pitwall-api-dfyi.onrender.com/health/ready     # deep: ?deep=true + X-Health-Token header
```
`eval_rag.py` isn't a gate yet: it exits 0 even on a regression. Compare its new file in `backend/evals/results/` with the last recorded run yourself.
`--gold evals/rag_heldout.json` runs the held-out set (36 Qs, its own results file, ending `-rag_heldout`): reported, never gated, and never tuned against. The bar's baseline is the latest gold file, never a `-rag_heldout` one. When one of its questions misses, fix the cause through a gold question of its own. Its intent answers are recorded in `evals/intent_cache_heldout.json`, so run it with `--gold evals/rag_heldout.json --intent-cache evals/intent_cache_heldout.json`, which asks Groq nothing; with `intent_cache.json` it would ask all 36 fresh (over a third of the model's 100 requests a day after Dec 14) and write them into the gold set's file.

## Local Prerequisites
- **Python:** 3.12 (`/opt/homebrew/bin/python3.12`). Not 3.14; ML packages lag.
- **Virtual env:** `backend/venv`
- **Node.js:** 20.19+ or 22.12+ (vitest runs on vite 7, which needs it; Next needs 20.9+). v23 at /opt/homebrew/bin/node; **pnpm** 10

## Gotchas

### Chat retrieval
- **Vector search is exact.** Migration 008 dropped the HNSW index.
  - **Why:** at about 1k chunks a scan takes about 10 ms, while the HNSW graph degraded after swap ingests. It returned unrelated documents for "Who won the 2024 Miami GP?".
  - **When to change:** add an approximate index back only past about 50k chunks, rebuilt after each bulk load.
- **Reranker:** bge-reranker-base, **off by default** (`RERANK_ENABLED=false`). On the Nov 1 eval it lowered hit@5 from 100% to 98.2% and MRR@5 from 0.91 to 0.74, and added ~0.9 s.
- **Entity linker:** `backend/app/rag/entities.py` maps classifier entities to knowledge-base refs and builds the filter. Category-only filters are never used (they hid the regulations docs).
- **Entity linking rule:** filters come from entities the classifier named (repaired to KB refs) and from unambiguous names in the question: full names, team and circuit names, circuit cities, famous corner names (`_CORNER_ALIASES`). The classifier doesn't know the 2026 newcomers, so the scan is needed.
  - **Weak aliases** only repair classifier output; a scan skips them. They are country names (including the refs `bahrain` and `monaco`), places that are also people or words (`americas`, `villeneuve`, `rodriguez`, `ricard`, `vegas`), word-like surnames (`stroll`) and `aston`.
  - **Race names:** a weak circuit alias counts inside a race name ("Monaco Grand Prix", "Singapore GP").
  - **Comparisons:** several entities of one kind get no filter, but a targeted search and a guaranteed slot each.
  - **A named corner wins:** when the scan finds only one circuit, through a corner name, it replaces a different classifier circuit that the question never names, even weakly, unless the question names a race ("GP", "Grand Prix"). A full circuit name or a race name never overrides ("the Japanese GP" names Suzuka with no alias to show it).
  - **Relaxing:** empty filters relax to season-only, then to none, judged on the filtered search alone. A race on the season's schedule file with nothing stored yet (its circuit and season find no chunk: not run, or run before the refresh) relaxes to its circuit first, so its earlier races come before the season's others ("Who is on pole for the Qatar Grand Prix?" on race weekend).
  - **Years the question doesn't write:** the classifier doesn't know today's date, so its season for such a question is a guess, and the linker's wins. A race named without a year (one circuit, "GP" or "Grand Prix" in the singular, no history words such as "most", "ever", "record", "every", "winners", "the first Abu Dhabi GP", and no words for a race still to come such as "when does", "will", "this weekend", "who's on pole") is its latest race doc and relaxes to its circuit first. "Last year" and "this season" are calendar years from `EntityLinker.today` (UTC): an eval question using them goes stale on January 1 unless the eval pins the date.
  - **Season pages:** a question with "title", "championship", "champion" or "standings" gets its season's page (`knowledge/seasons/`) a guaranteed slot: the year in the question, else the classifier's season, else the newest page. A season with no page gets none.
  - **Built once per process:** the chat's linker reads which seasons have race docs and season pages when it's built, and production keeps it. After an ingest, production still takes the old latest race for a race named without a year until Render restarts; a refresh's merge changes `backend/`, so its deploy rebuilds it.
- **Embeddings:** BAAI/bge-base-en-v1.5 (768 dim). Queries go through the HuggingFace router; ingestion runs locally with sentence-transformers.
- **Spend guard:** `consume_api_budget()` in Postgres caps HF calls per month (`HF_MONTHLY_CALL_LIMIT`). Without embeddings, retrieval falls back to `search_knowledge_text()` (full-text search).
- **LLM:** Groq, through the provider abstraction. `LLM_MODEL` writes the answers and `LLM_INTENT_MODEL` the intent JSON. Groq rate-limits each model separately.

### Bandwidth guard
- `backend/app/api/traffic.py` meters response bytes (headers and bodies) and request rate on every route except `/health*` (`API_DAILY_MB`, `API_DAILY_MB_PER_IP`, `API_REQUESTS_PER_MINUTE_PER_IP`).
  - **Defaults:** 150 MB a day overall, 15 MB a day per client, 120 requests a minute per client.
  - **Past the global budget,** the API answers 503 until midnight UTC.
  - **Not capped:** refusals and health checks. One source sending 100 refused requests a second adds about 3.5 GB a day.
  - **Not capped or counted:** CORS preflights. The CORS layer answers them before the guard runs.
  - **Alerting:** refusals and unmetered requests (health checks) are counted in `/health/ready` (`traffic`). `keepalive.yml` fails, and GitHub emails the owner, when the budget closes or either count passes 100k a day.
  - **Hard cap:** only an edge rate limit could cap refusals.
  - **Why:** Render bills outbound bandwidth beyond 5 GB a month and can't cap it, and the Render bill must stay at $7 a month.

### Data sources (2026 reality)
- **Jolpica:** results, qualifying, standings, schedules. No auth; CC BY-NC-SA 4.0.
- **OpenF1:** historical 2023+ laps, stints, pit stops, weather, race control, positions. Free tier: no auth, 3 requests a second and 30 a minute, CC BY-NC-SA 4.0. Primary timing source from Phase 1.
  - **Live-session block (verified 2026-11-01):** from 30 minutes before any F1 session until 30 minutes after it ends, OpenF1 returns 401 to unauthenticated clients for all data, past sessions included. The 30 minutes come from OpenF1's FAQ (read 2026-11-26), which calls that window live.
  - **So:** ingest after sessions end, retrying on 401; pre-ingest replays; and don't depend on OpenF1 when a page is viewed.
  - **One exception:** the browser headshot lookup (`frontend/lib/hooks/use-driver-photos.ts`). It falls back to the driver code and moves server-side in Phase 1.
- **FastF1:** since 2026-10-15 F1's archive returns 401 without an F1 TV login, and F1 blocks cloud IPs. FastF1 ≥3.9 runs **locally only**, with the owner's own F1 TV login. Never use it in CI or on Render.
  - **A free F1 account's live feed lacks the track map and telemetry.** `fastf1.livetiming save` with a free sign-in gets timing, tyres, pit in/out, race control and weather, but never subscribes `Position.z` or `CarData.z` (checked 2026-11-19, Vegas FP2).
- **f1db:** 1950–2017 backfill (#18), CC BY 4.0.
- **Race days:** the races table holds Jolpica's date and start in UTC, so Las Vegas (Saturday night local) is stored on the Sunday. The race, calendar and driver results responses add `local_date` (`backend/app/race_days.py`); pages show `raceDay(race)` (`frontend/lib/format.ts`), and the race docs' Date line and the chat's race calendar (`backend/app/rag/race_calendar.py`, a time on another day at the circuit) use it. Countdowns and past-or-next checks stay on the UTC date and time. A new circuit needs its zone in `CIRCUIT_ZONES` when it joins the calendar: until then its pages show the UTC day, and `test_every_circuit_with_a_race_doc_has_a_zone` fails only once its first race doc exists.
- PostgREST caps responses at 1,000 rows. Page with `.range()` (see `fetch_all` in `backend/app/db/supabase.py`); `.limit()` alone silently truncates.

### Infrastructure
- **Database:** Supabase Postgres + pgvector (Free tier; a keep-alive cron prevents pausing).
- **Redis (Upstash):** optional and unused. Its database was deleted in 2026; don't add hard dependencies on it.

## Code Conventions
- **TypeScript:** strict, 2-space indent, App Router, Zod for API validation, React Compiler lint rules (no refs read during render, no synchronous setState in effects)
- **Python:** Ruff (lint + format), Pydantic v2, async I/O; providers raise `LLMError`, and routes never import a vendor SDK
- **Commits:** `feat|fix|refactor|test|docs|chore|data: description (closes #N)`
- **Branches:** `main` (production; pull requests only, see Critical Rules), `feature/*`, `fix/*`, and `claude/*` from cloud sessions
- **Claude Code:** the `/issue` skill, and the design skills listed in `.claude/skills/SOURCES.md`. Rules auto-load by path from `.claude/rules/`: `frontend.md`, `design.md`, `backend.md`, `security.md`, `testing.md`, `workflow.md`; `design-skills.md` loads in every session
