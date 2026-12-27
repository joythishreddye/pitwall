# PitWall

**An AI race engineer for every Formula 1 fan.** Move over a track to see who won there. Click it to ask how.

**[Open PitWall](https://pitwall-teal.vercel.app)** &nbsp; [![CI](https://github.com/joythishreddye/pitwall/actions/workflows/ci.yml/badge.svg)](https://github.com/joythishreddye/pitwall/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

<a href="https://pitwall-teal.vercel.app"><img src="docs/pictures/homepage.gif" width="100%" alt="PitWall's homepage: the 2026 season's 23 tracks on a light map. A round night lens follows the mouse and names each race's winner in his team's color. A click on the Italian Grand Prix brings the engineer's answer: Antonelli started 19th and finished 3.857 seconds ahead of Russell."></a>

In F1, the pit wall is where race engineers read the data and make the calls. PitWall gives every fan that seat.

## What you can do

<img src="docs/pictures/on-a-phone.png" width="100%" alt="Three screens on a phone. The homepage, with the lens on the Italian Grand Prix and the engineer's answer under it. The 2026 season's end: Antonelli won by 101 points, his car in the wind tunnel with one line of air for each driver. The Italian Grand Prix's own page: Antonelli's race drawn on a chequered flag, from 19th at the start to first at the finish.">

- **Ask the engineer.** It reads the race data first, then answers.
- **Follow the title.** Both championships since 2018, with every weekend's points. Pull the drivers' season back to any race.
- **Weigh two drivers.** Any two of a season on a balance, one disc a race: see who was ahead, and since when.
- **Open any race.** Its story drawn on the flag, lap by lap, for all 196 since 2018. Move across it, or ask about it.

<img src="docs/pictures/race-page.png" width="100%" alt="The Italian Grand Prix 2026's page. A turquoise line crosses a chequered flag from 19th at the start to first at the finish, with the first lead on lap 18, sixth after the stop on lap 29, and past Russell on lap 50. Under it: Antonelli wins from 19th.">

<img src="docs/pictures/compare.png" width="100%" alt="The Compare page for 2021. Verstappen's and Hamilton's seasons hang from a balance as two stacks of discs, one a race, as wide as the points it paid and black for a win. It tips to Verstappen, 395.5 points to 387.5, and the dial marks Abu Dhabi, race 22, as the one that tipped it for good. Under it: Verstappen beat Hamilton by 8.">

## How an answer gets made

<img src="docs/pictures/how-an-answer-gets-made.png" width="100%" alt="One question's way to its answer. Is Blanchimont taken flat out? A small model guesses Monaco, which is wrong. Plain code links the corner to Spa. The search brings back Spa's guide first, and a bigger model answers from it.">

1. **Intent.** A small model picks out the drivers, teams, tracks and years. Here it guesses Monaco.
2. **Linking.** Plain code checks the guess against the names it knows. Blanchimont is at Spa.
3. **Search.** Postgres finds five passages close in meaning, Spa's pages first.
4. **Answer.** A bigger model reads them, with the latest standings, and writes.

## Is it right?

74 test questions with known answers run on every change to the search. A hit means one of the five passages is from the right page. MRR is how near the top it comes: 1.0 is always first.

| | Hits | MRR |
|---|--:|--:|
| Search by meaning alone | 88% | 0.80 |
| **With linking, as it runs live** | **100%** | **0.86** |
| 36 more it was never tuned on, first full run | 100% | 0.91 |

Without linking, the small model's guesses miss the right page nine times. A reranker stays switched off: it pushes that page down more often than up, and takes 2.9 seconds instead of 0.2. Six questions are also checked end to end, for facts missed or wrong.

[How it's measured, and what it can't tell](docs/retrieval-quality.md)

## How it's built

Next.js 16, React 19, TypeScript, Tailwind and GSAP on Vercel. Python, FastAPI and Pydantic on Render. Postgres with pgvector on Supabase. Open models through Groq and Hugging Face.

- **Tests:** 2,748 for the backend and 1,421 for the frontend on every pull request, plus 327 in a real browser before the look changes.
- **Outages:** with the small model down, linking alone still hits all 74. With no embeddings, full-text search hits 91%.
- **Spending:** paid calls, answers and the data it serves each have a cap. Refused requests still use a little, so a check twice a day emails me if they spike.
- **For everyone:** the keyboard and screen readers reach every track, and with reduced motion nothing glides.

## Run it locally

You'll need Node.js 20.19+ or 22.12+, pnpm 10, Python 3.12, a Supabase project and a Groq API key.

```bash
git clone https://github.com/joythishreddye/pitwall.git
cd pitwall

# Backend
cd backend
python3.12 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # fill in your keys
uvicorn app.main:app --reload     # http://localhost:8000/docs

# Frontend (new terminal, from the repo's root)
cd frontend
pnpm install
pnpm dev                          # http://localhost:3000
```

The database's migrations are in `supabase/migrations/`. To fill it, from `backend/`:

```bash
python scripts/seed_database.py --skip-fastf1 --standings-every-round   # results, qualifying and the standings after every race since 2018: about two hours, at the source's hourly limit
pip install sentence-transformers==4.1.0                                # embeds the documents on your machine
python scripts/ingest_knowledge.py                                      # writes and embeds the knowledge base
```

The race page's lap files are in the repo. After a new race, `scripts/fetch_race_laps.py` downloads its data, and the top of that file lists the three commands that turn it into the page's files.

Neither `pytest` in `backend/` nor `pnpm test` in `frontend/` needs a key.

## What's where

```
backend/
  app/          the API: races, standings, the briefing, and the engineer's search and answers
  knowledge/    the 246 documents the engineer reads
  evals/        the test questions, and the runs behind the numbers above
  scripts/      fill the database, build the knowledge base and the lap files, measure the search
  tests/
frontend/
  app/          the pages
  components/   what they're made of, the homepage's map included
  lib/          data hooks, schemas and plain functions
  e2e/          browser tests, with saved API answers to run against
  look/         takes pictures of a page at four window sizes, to check by eye
supabase/migrations/
docs/           how the answers are measured
```

## What's next

- **Predictions:** each race and the championship, tested on past seasons first.
- **Live:** any recent session replayed as if it were live.
- **Academy:** F1 for new fans, taught through real race moments.
- **A deeper engineer:** answers to "why" from lap times, and simulated what-ifs.

## Data, credits and licenses

- Results and standings: [Jolpica F1](https://github.com/jolpica/jolpica-f1) (CC BY-NC-SA 4.0)
- Timing data: [FastF1](https://github.com/theOehrly/Fast-F1) and [OpenF1](https://openf1.org) (CC BY-NC-SA 4.0)
- Circuit outlines: julesr0y/f1-circuits-svg (CC BY 4.0); Sepang's from bacinger/f1-circuits (MIT)
- Driver photos: © Formula 1, linked, not redistributed

The code is MIT-licensed ([LICENSE](LICENSE)). The data, the knowledge documents made from it and the pictures on this page follow their sources' terms ([DATA_LICENSE.md](DATA_LICENSE.md)), so PitWall stays non-commercial.

PitWall is an unofficial fan project, not associated in any way with the Formula 1 companies. F1, FORMULA ONE, FORMULA 1, GRAND PRIX and related marks are trademarks of Formula One Licensing B.V.

## Author

**Joythish Reddy Evuri**: [LinkedIn](https://www.linkedin.com/in/joythishreddy/) · [GitHub](https://github.com/joythishreddye). Built with [Claude Code](https://claude.com/claude-code).
