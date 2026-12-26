"""The retrieval eval's metrics: hit@5, recall@5 and MRR@5 for one question,
and each mode's means across the gold set (scripts/eval_rag.py). The merge
bar for chat and retrieval changes compares these numbers."""

import importlib.util
import sys
from pathlib import Path

import pytest

_SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
# The script imports its neighbour intent_cache.py, as `python scripts/...` allows
sys.path.insert(0, str(_SCRIPTS))
_spec = importlib.util.spec_from_file_location("eval_rag", _SCRIPTS / "eval_rag.py")
ev = importlib.util.module_from_spec(_spec)
# Its dataclasses look their module up by name while the file runs
sys.modules["eval_rag"] = ev
_spec.loader.exec_module(ev)


def test_the_first_expected_doc_sets_the_rank() -> None:
    hit, recall, rr = ev.score(["a", "b", "c", "d", "e"], ["c"])
    assert (hit, recall, rr) == (True, 1.0, pytest.approx(1 / 3))


def test_a_question_with_no_expected_doc_in_the_top_5_scores_nothing() -> None:
    assert ev.score(["a", "b", "c", "d", "e"], ["z"]) == (False, 0.0, 0.0)


def test_a_doc_past_the_top_5_doesnt_count() -> None:
    assert ev.score(["a", "b", "c", "d", "e", "z"], ["z"]) == (False, 0.0, 0.0)


def test_recall_counts_each_expected_doc_once() -> None:
    # A comparison expects two docs; the top 5 hold three chunks of one of them
    hit, recall, rr = ev.score(["x", "a", "x", "x", "b"], ["x", "y"])
    assert (hit, recall, rr) == (True, 0.5, 1.0)
    hit, recall, rr = ev.score(["a", "y", "x", "b", "c"], ["x", "y"])
    assert (hit, recall, rr) == (True, 1.0, 0.5)


def _question(qid: str, **modes: tuple[bool, float, float, float]):
    result = ev.QuestionResult(
        id=qid, kind="test", question="?", expected=["x"], intent={}
    )
    for mode in ev.MODES:
        hit, recall, rr, seconds = modes.get(mode, (False, 0.0, 0.0, 1.0))
        result.modes[mode] = ev.ModeResult(
            sources=[], seconds=seconds, hit=hit, recall=recall, reciprocal_rank=rr
        )
    return result


def test_each_mode_averages_over_the_questions() -> None:
    # Hit, recall and MRR average to different values, and each mean differs from
    # its median, so a swapped key or a median in place of a mean shows
    summary = ev.summarize(
        [
            _question("q1", **{"vector+intent": (True, 1.0, 1.0, 1.0)}),
            _question("q2", **{"vector+intent": (True, 0.75, 0.25, 2.0)}),
            _question("q3", **{"vector+intent": (False, 0.0, 0.0, 10.0)}),
        ]
    )
    assert set(summary) == set(ev.MODES)
    production = summary["vector+intent"]
    assert production["hit@5"] == pytest.approx(2 / 3)
    assert production["recall@5"] == pytest.approx(1.75 / 3)
    assert production["mrr@5"] == pytest.approx(1.25 / 3)
    # The median (2 s), not the mean (about 4.3 s) or the fastest (1 s), so one
    # slow question can't move it
    assert production["p50_seconds"] == 2.0
    assert summary["fulltext"]["hit@5"] == 0.0


def test_a_mode_no_question_ran_is_left_out() -> None:
    # A folder's pages have no full-text search, so no question has those modes
    questions = [_question(q) for q in ("q1", "q2")]
    for question in questions:
        for mode in ("fulltext", "fulltext+intent(raw)", "fulltext+intent"):
            del question.modes[mode]
    summary = ev.summarize(questions)
    assert set(ev.MODES) - set(summary) == {
        "fulltext",
        "fulltext+intent(raw)",
        "fulltext+intent",
    }


def test_the_gold_file_pins_the_day_last_year_is_read_against() -> None:
    # Gold v8's story-03 asks "What happened in Abu Dhabi last year?" on Dec 11,
    # 2026: in 2027 the linker's own clock would read it as 2026
    import json
    from datetime import date

    from app.rag.entities import EntityLinker

    clock = ev.pinned_clock({"asked_on": "2026-12-11"})
    assert clock is not None and clock() == date(2026, 12, 11)
    linker = EntityLinker(today=clock)
    assert linker.today().year - 1 == 2025

    shipped = json.loads(ev.GOLD_PATH.read_text())
    assert ev.pinned_clock(shipped)() == date(2026, 12, 11)


def test_a_question_file_without_a_date_keeps_the_real_clock() -> None:
    assert ev.pinned_clock({"version": 7, "questions": []}) is None


@pytest.mark.parametrize("asked_on", ["11 Dec 2026", "2026-13-01", 20261211, ""])
def test_a_date_that_isnt_iso_is_refused(asked_on) -> None:
    with pytest.raises(ValueError):
        ev.pinned_clock({"asked_on": asked_on})
