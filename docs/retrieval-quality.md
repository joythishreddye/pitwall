# Is the race engineer right?

How PitWall measures its answers, what the numbers changed, and what they can't tell. The short version is in the [README](../README.md#is-it-right).

## Finding the right page

The engineer reads five passages before it answers, so the first question is whether they come from the right page. `backend/scripts/eval_rag.py` puts 74 hand-written questions to the search: drivers, teams, races, circuits (some by a famous corner alone), rules, history, comparisons, and questions asked from a race's page. Each one lists the pages that hold its answer ([`rag_gold.json`](../backend/evals/rag_gold.json), version 8).

- **hit@5:** a passage from one of those pages is among the five.
- **MRR@5:** how near the top the first one comes. 1.0 means always first; a page that comes second counts 0.5, and a miss 0.

Every row comes from one run, [`2026-12-12T1856Z`](../backend/evals/results/2026-12-12T1856Z-local-local-linked.json). The small model's answers were recorded once and are replayed ([`intent_cache.json`](../backend/evals/intent_cache.json)), so two runs differ only in what changed.

| How it searches | hit@5 | MRR@5 | Median time |
|---|--:|--:|--:|
| Search by meaning alone | 87.8% | 0.80 | 0.38 s |
| + the small model's filters, used as they come | 87.8% | 0.74 | 0.17 s |
| **+ linking (what runs live)** | **100%** | **0.86** | **0.20 s** |
| + a reranker | 98.6% | 0.79 | 2.88 s |
| Small model down: linking reads the question alone | 100% | 0.87 | 0.22 s |
| Embeddings down: full-text search with linking | 90.5% | 0.78 | 0.14 s |
| Full-text search with the small model's filters | 77.0% | 0.67 | 0.14 s |
| Full-text search alone | 79.7% | 0.65 | 0.13 s |

The times are the search alone, on a laptop.

## What the numbers changed

**The small model's filters aren't enough.** On their own they fix eight of plain search's nine misses and make eight new ones:

- They file five rules questions and one corner question ("Who are the Degner curves named after?") under explainers, which hides the regulations and Suzuka's page.
- They put Blanchimont in Monaco. It's at Spa.
- The model doesn't know today's date, so it reads "last year" as 2023.

The ninth, an Abu Dhabi race with no year, plain search gets wrong too.

**So linking went in.** On Nov 1, 2026 it took hits from [78%](../backend/evals/results/2026-11-01T1835Z-local-local-raw.json) to [100%](../backend/evals/results/2026-11-01T1853Z-local-local-linked.json) on the 55 questions there were then. It's plain code ([`entities.py`](../backend/app/rag/entities.py)). It never filters on a kind of page alone, it turns names into the ones the pages use ("singapore" becomes `marina_bay`), it knows 24 corner names, and it reads the years a question means but doesn't write. A corner the question names beats a different circuit the model guessed.

**The reranker is switched off** (`RERANK_ENABLED`), and has been since those first runs. It moves the right page up for 7 questions and down for 17, one of them out of the five altogether ("How many points does a Grand Prix winner get?"), and takes 2.88 seconds instead of 0.20.

**The biggest jump came from cutting pages up better.** The splitter used to drop any section under 20 words, which was every driver's overview and every race's pit stops. Joining those to the section next to them took search by meaning from 68% to 92% on the questions of the day (Nov 28, 2026).

**Search is exact.** An approximate index (HNSW) had degraded after bulk reloads and was dropped. That took search by meaning from 58% to 69% on an earlier set of 55 questions; the live setup's numbers didn't move.

## Questions it was never tuned on

Linking was built against that first set's misses, so another 36 ([`rag_heldout.json`](../backend/evals/rag_heldout.json)) were written in phrasings the first set doesn't use and saved before they were ever run. On the first full run the live setup scored 100% and 0.91 ([results](../backend/evals/results/2026-11-29T0142Z-local-local-linked-rag_heldout.json)). Nothing is tuned against them: when one misses, the cause gets a question of its own in the first set.

## Checking the answers themselves

Finding the right page doesn't make the sentence right. On Dec 11, 2026 the live engineer got three story questions wrong: it gave the champion points for fastest laps, which ended in 2025, told the 2023 Abu Dhabi race as 2026's, and called a one-two finish that didn't happen.

So `backend/scripts/check_answers.py` puts six questions through the live setup's own steps and fails an answer that misses a fact it must have, makes a claim it mustn't, runs long or comes back empty ([`answer_checks.json`](../backend/evals/answer_checks.json)). It's run by hand after changes to the chat, since each run uses up part of the free model quota the live site shares.

## What this can't tell

- **It's small and hand-written.** 74 questions show a break, not a rate for every question a fan might ask.
- **It's strict.** Three of plain search's nine misses found the season's summary page, which has the answer too, and two of the small model's nine found an explainer that covers it. Counting those, plain search is at 92% and the small model's filters at 91%.
- **It knows its own examples.** Three questions that matched the examples in the small model's prompt were reworded.
- **It doesn't cover false alarms,** like "a stroll" turning into Lance Stroll. Unit tests do.
- **Six checked answers aren't many.** A wrong fact in any other answer gets through.

## When a change passes

No question may go from hit to miss in the live setup, and neither number may drop. After new race results are loaded, a lower MRR alone is reported but doesn't block, since new numbers reorder pages that were nearly tied and the engineer reads all five anyway.

```bash
cd backend && source venv/bin/activate
python scripts/eval_rag.py --intent-cache evals/intent_cache.json
```

It needs the database, the local models (`pip install sentence-transformers==4.1.0`) and about eight minutes.
