"""Ask the engineer the homepage's questions and check what it answers.

Usage (from backend/):
    python scripts/check_answers.py                  # each question once
    python scripts/check_answers.py --runs 2         # each question twice
    python scripts/check_answers.py --only chip-1 --out /path/to/answers.json

Each question in evals/answer_checks.json goes through the chat's pipeline on
this machine: the intent model and the answer model on Groq, asked as the chat
asks them; query embeddings computed locally (the same model, no HuggingFace
calls); the knowledge base and the standings from Supabase. An answer fails
when it misses a fact it must say, makes a claim it must not, runs past its
word cap, carries a heading or is empty. Exits 1 on any failure.

Spend: two Groq requests a question each run (the intent model's and the
answer model's), from the free tier's daily limits, which production shares.
The chat route's rate limits and daily answer budget don't apply here. Never
run it in CI.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import re
import sys
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

CHECKS_PATH = ROOT / "evals" / "answer_checks.json"

# Curly quotes, Unicode hyphens and dashes (U+2010 to U+2015) and no-break
# spaces read as their ASCII forms: the live answers wrote "isn't",
# "season-closing" and "one-two" with U+2019 and U+2011
_ASCII = str.maketrans(
    {
        "\u2018": "'",
        "\u2019": "'",
        "\u201b": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u00a0": " ",
        "\u202f": " ",
        **{chr(code): "-" for code in range(0x2010, 0x2016)},
    }
)
# A word: letters or digits, joined by an apostrophe, a point, a colon or a
# hyphen ("isn't", "1:51:15.281" and "season-closing" are one word each)
_WORD = re.compile(r"[^\W_]+(?:['.:-][^\W_]+)*")
# A Markdown heading, or a line that is only bold text ("**Points dominance**")
_HEADING = re.compile(r"#{1,6}\s.*|\*\*[^*]+\*\*:?|__[^_]+__:?")
_USAGE = "groq usage"


def _is_usage(record: logging.LogRecord) -> bool:
    return isinstance(record.msg, str) and record.msg.startswith(_USAGE)


class GroqUsage(logging.Handler):
    """Adds up the tokens Groq reports for each model: app.llm.groq logs every
    request's ("groq usage model=... total=..."), so a run shows its spend.
    Only answered requests report usage: one refused (a 429 waited out) or
    failed isn't counted, though Groq may count it against a daily cap."""

    def __init__(self) -> None:
        super().__init__(logging.INFO)
        self.tokens: Counter[str] = Counter()
        self.requests: Counter[str] = Counter()

    def emit(self, record: logging.LogRecord) -> None:
        args = record.args
        if _is_usage(record) and isinstance(args, tuple) and len(args) == 4:
            model, _prompt, _completion, total = args
            self.requests[str(model)] += 1
            self.tokens[str(model)] += int(total or 0)

    def lines(self) -> list[str]:
        """One line a model: its tokens and requests."""
        lines = []
        for model in sorted(self.requests):
            count = self.requests[model]
            requests = f"{count} request{'' if count == 1 else 's'}"
            lines.append(f"{model}: {self.tokens[model]:,} tokens in {requests}")
        return lines


@dataclass(frozen=True)
class Check:
    """One question, the facts its answer must say and the claims it must not."""

    id: str
    question: str
    must: tuple[re.Pattern[str], ...]
    must_not: tuple[re.Pattern[str], ...]
    max_words: int


def _patterns(check_id: str, key: str, values: object) -> tuple[re.Pattern[str], ...]:
    if not isinstance(values, list) or not all(isinstance(v, str) for v in values):
        raise ValueError(f"{check_id}: {key} must be a list of patterns")
    patterns = []
    for value in values:
        if not value:
            raise ValueError(f"{check_id}: an empty {key} pattern matches anything")
        try:
            patterns.append(re.compile(value, re.IGNORECASE))
        except re.error as exc:
            raise ValueError(f"{check_id}: bad {key} pattern {value!r}: {exc}") from exc
    return tuple(patterns)


def load_checks(path: Path = CHECKS_PATH) -> tuple[date, list[Check]]:
    """The day the questions were asked on and their checks.

    Raises:
        ValueError: The file has no ISO ``asked_on`` date, no checks, a check
            without its fields, a repeated id, a cap below 1 or a pattern that
            doesn't compile.
    """
    data = json.loads(path.read_text())
    asked_on_text = data.get("asked_on")
    if not isinstance(asked_on_text, str):
        raise ValueError("asked_on must be a YYYY-MM-DD date")
    asked_on = date.fromisoformat(asked_on_text)
    items = data.get("checks")
    if not isinstance(items, list) or not items:
        raise ValueError("checks must be a non-empty list")
    checks: list[Check] = []
    seen: set[str] = set()
    for item in items:
        check_id = item.get("id") if isinstance(item, dict) else None
        if not isinstance(check_id, str) or not check_id:
            raise ValueError(f"a check without an id: {item!r}")
        if check_id in seen:
            raise ValueError(f"{check_id}: the id is used twice")
        seen.add(check_id)
        question = item.get("question")
        if not isinstance(question, str) or not question.strip():
            raise ValueError(f"{check_id}: no question")
        max_words = item.get("max_words")
        if not isinstance(max_words, int) or isinstance(max_words, bool):
            raise ValueError(f"{check_id}: max_words must be a whole number")
        if max_words < 1:
            raise ValueError(f"{check_id}: max_words must be at least 1")
        checks.append(
            Check(
                id=check_id,
                question=question,
                must=_patterns(check_id, "must", item.get("must", [])),
                must_not=_patterns(check_id, "must_not", item.get("must_not", [])),
                max_words=max_words,
            )
        )
    return asked_on, checks


def normalize(text: str) -> str:
    """The answer with curly quotes, Unicode hyphens and no-break spaces in ASCII."""
    return text.translate(_ASCII)


def word_count(text: str) -> int:
    """Words in an answer; Markdown marks and list bullets don't count."""
    return len(_WORD.findall(text))


def headings(text: str) -> list[str]:
    """The answer's heading lines: a ``#`` line, or a line of bold text alone.
    Bold inside a sentence is fine."""
    return [
        line.strip() for line in text.splitlines() if _HEADING.fullmatch(line.strip())
    ]


def failures(answer: str, check: Check) -> list[str]:
    """Why an answer fails its check, one reason a line; empty when it passes."""
    text = normalize(answer).strip()
    if not text:
        return ["empty answer"]
    reasons = [f"doesn't say /{p.pattern}/" for p in check.must if not p.search(text)]
    for pattern in check.must_not:
        found = pattern.search(text)
        if found:
            reasons.append(f"says {found.group(0)!r} (must not: /{pattern.pattern}/)")
    words = word_count(text)
    if words > check.max_words:
        reasons.append(f"{words} words, over the cap of {check.max_words}")
    reasons.extend(f"heading {line!r}" for line in headings(text))
    return reasons


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--checks", type=Path, default=CHECKS_PATH)
    parser.add_argument(
        "--runs", type=int, default=1, help="Ask each question this many times"
    )
    parser.add_argument(
        "--only", action="append", default=[], help="A check id; repeat for more"
    )
    parser.add_argument("--out", type=Path, help="Also write every answer here")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be at least 1")

    asked_on, checks = load_checks(args.checks)
    if args.only:
        unknown = set(args.only) - {c.id for c in checks}
        if unknown:
            parser.error(f"no check named {', '.join(sorted(unknown))}")
        checks = [c for c in checks if c.id in args.only]

    # Here, not at the top, so the tests can load this file without the
    # database client, Groq's SDK or the embedding model
    from intent_cache import PatientLLM

    from app.api.routes.chat import (
        ANSWER_MAX_TOKENS,
        ANSWER_TEMPERATURE,
        _fetch_current_standings_sync,
    )
    from app.config import settings
    from app.db.supabase import get_supabase
    from app.llm.base import LLMError
    from app.llm.factory import create_llm
    from app.rag.embedder import Embedder
    from app.rag.entities import EntityLinker
    from app.rag.how_it_went import laps_for
    from app.rag.prompt import build_rag_prompt
    from app.rag.race_calendar import last_year_note, race_calendar_note
    from app.rag.retriever import Retriever
    from app.replay.facts import race_facts

    logging.basicConfig(
        level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s"
    )
    usage = GroqUsage()
    groq_log = logging.getLogger("app.llm.groq")
    groq_log.setLevel(logging.INFO)
    groq_log.addHandler(usage)
    for handler in logging.getLogger().handlers:
        # Counted, not printed: one line a request is noise
        handler.addFilter(lambda record: not _is_usage(record))
    db = get_supabase()
    linker = EntityLinker.from_db(db)
    # "last year" means the year before the day the questions were asked
    linker.today = lambda: asked_on
    embedder = Embedder.get()
    intent_llm = PatientLLM(create_llm(settings.llm_intent_model))
    answer_llm = PatientLLM(create_llm(settings.llm_model))

    records: list[dict] = []
    for run in range(1, args.runs + 1):
        for check in checks:
            # As the chat route builds it, but with the local embedder, no
            # reranker (production's default) and no time limit on the intent
            # model, whose rate limits are waited out
            retriever = Retriever(
                db=db,
                llm=intent_llm,
                embedder=embedder,
                linker=linker,
                rerank_enabled=False,
                intent_timeout=0,
            )
            chunks = await retriever.retrieve(check.question)
            standings = await asyncio.to_thread(_fetch_current_standings_sync, db)
            laps = laps_for(check.question, retriever.last_race)
            messages = build_rag_prompt(
                query=check.question,
                chunks=[
                    {"content": c.content, "source": c.source, "metadata": c.metadata}
                    for c in chunks
                ],
                standings_context=standings,
                calendar_context=race_calendar_note(),
                race_facts=race_facts(laps, check.question) if laps else None,
                year_note=last_year_note(check.question, asked_on),
            )
            try:
                answer = await answer_llm.generate(
                    messages,
                    temperature=ANSWER_TEMPERATURE,
                    max_tokens=ANSWER_MAX_TOKENS,
                )
                reasons = failures(answer, check)
            except LLMError as exc:
                answer = ""
                reasons = [f"the answer model failed: {exc}"]
            sources = [c.source for c in chunks]
            verdict = "FAIL" if reasons else "pass"
            print(f"\n[run {run}] {check.id} {verdict}: {check.question}")
            print(f"  sources ({retriever.last_mode}): {', '.join(sources) or 'none'}")
            for line in answer.strip().splitlines():
                print(f"  | {line}")
            for reason in reasons:
                print(f"  ! {reason}")
            records.append(
                {
                    "run": run,
                    "id": check.id,
                    "question": check.question,
                    "retrieval": retriever.last_mode,
                    "sources": sources,
                    "answer": answer,
                    "failures": reasons,
                }
            )

    failed = [r for r in records if r["failures"]]
    print(f"\n{len(records) - len(failed)} of {len(records)} answers passed")
    spent = "; ".join(usage.lines()) or "no usage reported"
    print(f"Groq (answered requests only): {spent}")
    if args.out:
        args.out.write_text(
            json.dumps(
                {
                    "run_at": datetime.now(UTC).strftime("%Y-%m-%dT%H%MZ"),
                    "asked_on": asked_on.isoformat(),
                    "answer_model": settings.llm_model,
                    "intent_model": settings.llm_intent_model,
                    "groq_usage": {
                        model: {
                            "requests": usage.requests[model],
                            "tokens": usage.tokens[model],
                        }
                        for model in sorted(usage.requests)
                    },
                    "answers": records,
                },
                indent=2,
                ensure_ascii=False,
            )
            + "\n"
        )
        print(f"Saved {args.out}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
