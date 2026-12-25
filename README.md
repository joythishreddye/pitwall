# PitWall

> An AI race engineer for every Formula 1 fan. Unofficial fan project.

[![CI](https://github.com/joythishreddye/pitwall/actions/workflows/ci.yml/badge.svg)](https://github.com/joythishreddye/pitwall/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Built with Claude Code](https://img.shields.io/badge/Built%20with-Claude%20Code-blueviolet)](https://claude.com/claude-code)

In F1, the pit wall is where race engineers read the data and call the strategy. PitWall puts that seat in your browser: ask the race engineer anything, from "what is an undercut?" to "why are Mercedes so fast this year?", in an interface built like a team's timing screens.

**Live:** [pitwall-teal.vercel.app](https://pitwall-teal.vercel.app)

## What works today

### Race Engineer chat
Answers come from a retrieval pipeline over 245 knowledge documents (1,260 chunks): driver, team and race reports for 2018–2026, the 2026 regulations, and explainers.

1. **Intent:** `gpt-oss-20b` pulls out the drivers, teams, circuits and seasons a question is about, in JSON mode.
2. **Entity linking:** a deterministic linker maps those names to the refs the knowledge base uses ("Lando Norris" becomes `norris`, "Singapore" becomes `marina_bay`). It also catches names the model missed and builds the metadata filter.
3. **Search:** pgvector cosine search over BGE-base-en-v1.5 embeddings, plus a targeted search for each named driver or team, so comparisons get both sides.
4. **Answer:** `gpt-oss-120b` on Groq streams the reply over Server-Sent Events, with the latest standings injected as context.

The pipeline degrades instead of failing. Without embeddings (an outage, or the monthly spend ceiling reached), it falls back to Postgres full-text search with the same filters.

### Retrieval quality, measured
`python scripts/eval_rag.py` scores retrieval against a hand-written gold set (`backend/evals/rag_gold.json`) covering drivers, teams, races, circuits (including famous corners named without their circuit), rules, history and head-to-head comparisons. A question counts as a hit when a document holding its answer lands in the top 5. Every row below comes from one run on its 70-question version 6 (`backend/evals/results/2026-11-28T1504Z-local-local-linked.json`) and is scored on the same classifier outputs, recorded once and replayed (`backend/evals/intent_cache.json`), so two runs differ only in what changed.

| Pipeline | hit@5 | MRR@5 |
|---|---|---|
| Vector search alone | 92.9% | 0.85 |
| + the classifier's filters, used as-is | 90.0% | 0.77 |
| + entity linking (production) | **100%** | **0.87** |
| + cross-encoder reranking | 98.6% | 0.81 |
| Full-text fallback (no embeddings), linked filters | 90.0% | 0.78 |
| Classifier down: the linker's own name scan | 100% | 0.88 |

The classifier's own filters cost answers here. They file five rules questions and one corner question ("Who are the Degner curves named after?") under the explainers category, which hides the regulations pages and Suzuka's, they file Blanchimont under Monaco, and they rank worse overall (MRR@5 0.77 against 0.85). Entity linking never filters on a category alone, it maps 24 famous corner names to their circuits, and a corner the question names beats a different circuit the classifier guessed; it takes hit@5 to 100%. With the classifier down, the linker's scan of the question for names still finds every answer, and on this set it ranks slightly better (0.88 against 0.87). Reranking lost one question and ranked the rest worse, and took the median question from 0.32 to 2.85 seconds on a laptop CPU, so it ships switched off (`RERANK_ENABLED`).

The biggest jump in plain vector search came from the chunker, not the search. It used to drop any section under 20 words, which was every driver's overview and every race's pit-stop line; joining those to a neighbouring section (Nov 28) took vector search alone from 68% to 92% hit@5.

Caveats:
- The gold set is small and hand-written, and the linker was built against its failures.
- Three questions that matched the classifier's own prompt examples were paraphrased.
- False-positive cases (a word like "stroll" or "China" turning into a filter) are covered by unit tests, not by the eval.
- Vector search is exact. An approximate (HNSW) index had degraded after bulk re-ingests and was dropped. Exact search raised plain vector search from 58% to 69% hit@5 on the earlier 55-question gold set; production results didn't change.

A held-out set of 36 questions (`backend/evals/rag_heldout.json`), written in phrasings the gold set doesn't use and never tuned against, scored 100% hit@5 and 0.91 MRR@5 in production mode on its first full run (`backend/evals/results/2026-11-29T0142Z-local-local-linked-rag_heldout.json`).

### Season data
Standings, results, qualifying and driver profiles for 2018–2026, with lap times, tyre stints and pit stops from 2022. Ingested from Jolpica and FastF1 into Supabase Postgres and served by FastAPI.

### Pit-wall interface
Next.js 16 and GSAP: circuit outlines that draw themselves, chat shown as radio transmissions, a homepage that maps the season: all 23 tracks, a night lens that lights each one in its winner's team color, and a click on a track that's been raced opens the race engineer's answer about it (race week parks the lens on the next race with a countdown, after a race on its podium), team-color accents throughout.

## Engineering notes

- **Swappable LLMs:** routes depend on a provider interface, never on an SDK. When Groq retired Llama 3.3 70B, moving to gpt-oss was a config change (`LLM_MODEL`, `LLM_INTENT_MODEL`).
- **Readiness, not just liveness:** `GET /health/ready` checks the database, both models and the embedding service. A twice-daily GitHub Actions job keeps the free database awake and emails on outages.
- **Spend guardrails:**
  - Paid inference calls go through a monthly ceiling counted in Postgres, which fails closed.
  - Chat has per-client and global rate limits.
  - The API meters the bandwidth it serves and stops at a daily budget, so normal traffic can't push hosting past the plan. Refused requests still use some bandwidth, so a sustained flood could. The twice-daily health check emails the owner when one starts, usually days before it would cost anything.
- **Evals gate retrieval changes:** every retrieval change is scored against the gold set above. That's how the linker went in and the reranker came out.
- **Tests and CI:** over 780 backend tests (pytest) and over 70 frontend unit tests (vitest). Every pull request and every merge to main runs ruff, pytest, ESLint, vitest, TypeScript and a production build; Playwright screenshot tests at three widths run locally before each UI change.

## Roadmap

| Phase | Target | What ships |
|---|---|---|
| Data spine v2 | Dec 2026 | A briefing homepage, OpenF1 ingestion, an automated post-race pipeline, pace and time-loss analytics |
| Live | Dec 2026 | Replay any recent session "as if live": track map, timing tower, AI insights |
| Predictions | Jan 2027 | Race predictions and a championship simulator, tested on past seasons. The public log, posted before each session and scored after, starts with the 2027 season |
| Academy | Jan 2027 | A learning path for new fans: lessons that replay real race moments, quizzes, streaks |
| Race Engineer agent | Feb 2027 | Tool-calling agent: "why" answers built from time-loss data, simulated what-ifs, rulebook search |
| Launch | Feb 2027 | Polish, mobile and accessibility, ready for the 2027 season |

## Architecture

```
Browser ── Next.js 16 on Vercel
              │  HTTPS + Server-Sent Events
              ▼
         FastAPI on Render ──── Groq (gpt-oss-120b answers, gpt-oss-20b intent)
              │           └──── HuggingFace (BGE query embeddings)
              ▼
     Supabase Postgres + pgvector ◄── ingestion: Jolpica, FastF1 (OpenF1 next)
```

## Run it locally

Prerequisites: Node.js 20.9+, pnpm 10, Python 3.12, a Supabase project, and a Groq API key.

```bash
git clone https://github.com/joythishreddye/pitwall.git
cd pitwall

# Backend
cd backend
python3.12 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # fill in your keys
uvicorn app.main:app --reload     # http://localhost:8000/docs

# Frontend (new terminal)
cd frontend
pnpm install
pnpm dev                          # http://localhost:3000
```

Database migrations live in `supabase/migrations/`. Seed data with `python scripts/seed_database.py --skip-fastf1`, then build the knowledge base with `python scripts/ingest_knowledge.py`.

## Data, credits and licenses

- Results and standings: [Jolpica F1](https://github.com/jolpica/jolpica-f1) (CC BY-NC-SA 4.0)
- Timing data: [FastF1](https://github.com/theOehrly/Fast-F1) and [OpenF1](https://openf1.org) (CC BY-NC-SA 4.0)
- Circuit outlines: julesr0y/f1-circuits-svg (CC BY 4.0); Sepang's from bacinger/f1-circuits (MIT)
- Driver photos: © Formula 1, linked, not redistributed

The code is MIT-licensed ([LICENSE](LICENSE)). The data and the generated knowledge documents follow their sources' terms ([DATA_LICENSE.md](DATA_LICENSE.md)), so PitWall stays non-commercial.

PitWall is not associated in any way with the Formula 1 companies. F1, FORMULA ONE, FORMULA 1, GRAND PRIX and related marks are trademarks of Formula One Licensing B.V.

## Author

**Joythish Reddy Evuri**: [LinkedIn](https://www.linkedin.com/in/joythishreddy/) · [GitHub](https://github.com/joythishreddye)
