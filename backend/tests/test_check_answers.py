"""The answer check (scripts/check_answers.py): which answers to the homepage's
questions pass. Dec 11's live answers are replayed: the three story answers
the engineer got wrong must fail for the reasons they were wrong, and the
three it got right must pass. No network: the script's main() isn't run."""

import importlib.util
import json
import logging
import re
import sys
from datetime import date
from pathlib import Path

import pytest

_BACKEND = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "check_answers", _BACKEND / "scripts" / "check_answers.py"
)
ca = importlib.util.module_from_spec(_spec)
# Its dataclass looks its module up by name while the file runs
sys.modules["check_answers"] = ca
_spec.loader.exec_module(ca)

_LIVE = json.loads(
    (_BACKEND / "tests" / "data" / "live_answers_2026-12-11.json").read_text()
)["answers"]
_ASKED_ON, _CHECKS = ca.load_checks()
CHECKS = {c.id: c for c in _CHECKS}


def _reasons(check_id: str, answer: str) -> str:
    return "\n".join(ca.failures(answer, CHECKS[check_id]))


def _write(tmp_path: Path, checks: list[dict], asked_on: object = "2026-12-11"):
    path = tmp_path / "checks.json"
    path.write_text(json.dumps({"asked_on": asked_on, "checks": checks}))
    return path


def _check(**fields) -> dict:
    return {
        "id": "q",
        "question": "Who won?",
        "must": [],
        "must_not": [],
        "max_words": 50,
        **fields,
    }


# The shipped checks


def test_the_shipped_file_has_the_six_questions_asked_on_dec_11() -> None:
    assert _ASKED_ON == date(2026, 12, 11)
    assert list(CHECKS) == [
        "chip-1",
        "chip-2",
        "chip-3",
        "chip-4",
        "after-race",
        "race-week",
    ]
    for check_id, check in CHECKS.items():
        assert check.question == _LIVE[check_id]["question"]


def test_the_story_questions_are_the_retrieval_evals_too() -> None:
    gold = json.loads((_BACKEND / "evals" / "rag_gold.json").read_text())
    story = {q["id"]: q["question"] for q in gold["questions"]}
    assert story["story-01"] == CHECKS["chip-1"].question
    assert story["story-02"] == CHECKS["after-race"].question
    assert story["story-03"] == CHECKS["race-week"].question
    assert gold["asked_on"] == _ASKED_ON.isoformat()


# Dec 11's live answers


def test_the_live_title_answer_fails_for_its_finale_its_bonus_and_its_shape() -> None:
    reasons = _reasons("chip-1", _LIVE["chip-1"]["answer"])
    # It never said when he took the lead
    assert "doesn't say /\\b(lead|led)\\b" in reasons
    # "He won the season-closing Italian Grand Prix at Monza" (round 13 of 23)
    assert "says 'season-closing Italian Grand Prix at Monza'" in reasons
    # "...the extra points from sprint races and fastest-lap bonuses"
    assert "'fastest-lap bonuses'" in reasons
    assert "over the cap of 120" in reasons
    assert "heading '**Points dominance**'" in reasons
    # It named Mexico City only for a P3 there, never as where he won it
    assert "doesn't say /(clinch|decid" in reasons


def test_the_live_after_race_answer_fails_for_reading_2023() -> None:
    reasons = _reasons("after-race", _LIVE["after-race"]["answer"])
    assert "'2023'" in reasons
    assert '"isn\'t in the data"' in reasons
    assert '"don\'t include a race report"' in reasons
    # It said 2026, only to say the 2026 race had no report
    assert "doesn't say" not in reasons


def test_the_live_last_year_answer_fails_for_reading_2023() -> None:
    reasons = _reasons("race-week", _LIVE["race-week"]["answer"])
    assert "doesn't say /\\b2025\\b/" in reasons
    assert "'2023'" in reasons
    # "a solid Red Bull one-two", which 2023's result wasn't either
    # The match runs from the sentence's start, so the reason shows the claim
    assert 'combined with a solid Red Bull one-two"' in reasons
    assert "heading '**Abu Dhabi Grand Prix 2023 - Race Summary**'" in reasons
    assert "over the cap of 120" in reasons


def test_a_mclaren_one_two_in_2025_fails_however_it_is_written() -> None:
    # A local run on Dec 11: Verstappen won, so McLaren had second and third
    answer = (
        "At the 2025 Abu Dhabi Grand Prix Max Verstappen won from pole, and "
        "McLaren secured a 1-2 finish with Oscar Piastri second."
    )
    assert "McLaren secured a 1-2'" in _reasons("race-week", answer)
    nb_hyphen = answer.replace("-", "\u2011")
    assert "McLaren secured a 1-2'" in _reasons("race-week", nb_hyphen)


@pytest.mark.parametrize(
    "claim",
    [
        "McLaren had a 1-2 finish",
        "McLaren finished 1-2",
        "McLaren went one-two",
        "McLaren had their first one-two",
        "McLaren finished one-two behind him",
        "it was a Red Bull 1-2",
        "McLaren's one-stop strategy delivered a 1-2 finish",
    ],
)
def test_any_one_two_claimed_fails(claim: str) -> None:
    answer = (
        "Max Verstappen won the 2025 Abu Dhabi Grand Prix from pole, Oscar "
        f"Piastri finished second, and {claim}."
    )
    failures = ca.failures(answer, CHECKS["race-week"])
    assert any(r.startswith("says ") for r in failures), failures


@pytest.mark.parametrize(
    "denial",
    [
        "denying McLaren a one-two",
        "so McLaren had no one-two",
        "so McLaren didn\u2019t have a one-two",  # a curly apostrophe
        "so McLaren did not have a 1-2 finish",
        "so McLaren never had a one-two",
        "so McLaren missed out on a one-two",
        "1-2 seconds clear of McLaren",
    ],
)
def test_denying_a_one_two_is_fine(denial: str) -> None:
    answer = (
        "At the 2025 Abu Dhabi Grand Prix Max Verstappen won from pole, "
        f"{denial}: Oscar Piastri was second and Lando Norris third."
    )
    assert ca.failures(answer, CHECKS["race-week"]) == []


def test_a_one_two_on_its_own_line_fails_after_a_no_on_another() -> None:
    answer = (
        "Max Verstappen won the 2025 Abu Dhabi Grand Prix from pole.\n"
        "- No safety car\n- Oscar Piastri and Lando Norris finished 1-2 behind him"
    )
    assert any(r.startswith("says ") for r in ca.failures(answer, CHECKS["race-week"]))


@pytest.mark.parametrize(
    "answer",
    [
        "In 2026, Verstappen started fourth and won from pole.",
        "In 2026, Verstappen started fourth and led from pole to the flag.",
        "In 2026, Verstappen, in pole position, controlled the race from fourth.",
        "In 2026, Verstappen qualified in pole position and won from fourth.",
    ],
)
def test_verstappen_on_pole_fails_however_it_is_written(answer: str) -> None:
    assert any(r.startswith("says ") for r in ca.failures(answer, CHECKS["after-race"]))


def test_losing_the_championship_lead_is_not_losing_the_title() -> None:
    answer = (
        "Antonelli won the 2026 title with 442 points. Russell led after rounds 1 "
        "and 2 but lost the championship lead to him at round 3 in Japan, and the "
        "title was decided at round 19 in Mexico City."
    )
    assert not [r for r in ca.failures(answer, CHECKS["chip-1"]) if "lost" in r]


@pytest.mark.parametrize(
    "answer",
    [
        "Verstappen started fourth, with Norris on pole position, and won.",
        "Verstappen won from fourth on the grid, while Piastri started on pole.",
        "Verstappen didn't start from pole: he started fourth and won.",
        "Verstappen started fourth and won; his teammate started on pole.",
    ],
)
def test_another_driver_on_pole_is_fine(answer: str) -> None:
    assert not [
        r for r in ca.failures(answer, CHECKS["after-race"]) if r.startswith("says")
    ]


@pytest.mark.parametrize(
    ("check_id", "answer", "reason"),
    [
        # Codex's review, Dec 11: each says the right words in a wrong story
        (
            "after-race",
            "Verstappen won the 2026 Abu Dhabi Grand Prix from pole.",
            "says 'Verstappen won the 2026 Abu Dhabi Grand Prix from pole'",
        ),
        (
            "after-race",
            "Verstappen won the 2026 Abu Dhabi Grand Prix from pole.",
            "doesn't say /(fourth|4th",
        ),
        (
            "chip-1",
            "Antonelli lost the title after round 3 in Mexico.",
            "says 'lost the title'",
        ),
        (
            "chip-1",
            "Antonelli lost the title after round 3 in Mexico.",
            "doesn't say /\\b(lead|led)\\b",
        ),
    ],
)
def test_the_right_words_in_a_wrong_story_fail(
    check_id: str, answer: str, reason: str
) -> None:
    assert reason in _reasons(check_id, answer)


@pytest.mark.parametrize("check_id", ["chip-2", "chip-3", "chip-4"])
def test_the_live_answers_that_were_right_pass(check_id: str) -> None:
    assert ca.failures(_LIVE[check_id]["answer"], CHECKS[check_id]) == []


# Right answers to the story questions, as the fixed engineer should give them


@pytest.mark.parametrize(
    ("check_id", "answer"),
    [
        (
            "chip-1",
            "Kimi Antonelli took the lead from George Russell after round 3, the "
            "Japanese Grand Prix, and never lost it. He won 10 of the 23 races and "
            "stood on the podium 18 times. The title was settled at round 19 in "
            "Mexico City, where he was 119 points ahead with four races left, and "
            "he finished on 442 points, 101 clear of Max Verstappen.",
        ),
        (
            "after-race",
            "Max Verstappen started the 2026 Abu Dhabi Grand Prix fourth on the "
            "grid and won by 1.672 seconds from Oscar Piastri, who came through "
            "from fifth. Kimi Antonelli started second and finished third. The "
            "race report doesn't say how the lead changed hands.",
        ),
        (
            "race-week",
            "At the 2025 Abu Dhabi Grand Prix, Max Verstappen won from pole. Oscar "
            "Piastri finished second, 12.594 seconds back, and Lando Norris was "
            "third. It was the last race of 2025.",
        ),
    ],
)
def test_a_right_story_answer_passes(check_id: str, answer: str) -> None:
    assert ca.failures(answer, CHECKS[check_id]) == []


def test_the_finale_rule_doesnt_catch_monza_in_a_sentence_of_its_own() -> None:
    answer = (
        "He won at Suzuka in round 3 to take the lead, won the Italian Grand Prix "
        "from 19th on the grid, and sealed it in Mexico City. Verstappen won the "
        "last race."
    )
    assert ca.failures(answer, CHECKS["chip-1"]) == []
    # Saying the point is gone is right
    no_point = (
        "There's been no fastest-lap point since 2025. He led from round 3 and "
        "clinched it in Mexico."
    )
    assert ca.failures(no_point, CHECKS["chip-1"]) == []


# The rules, one at a time


def _one(**fields):
    return ca.Check(
        id="q",
        question="?",
        must=tuple(re.compile(p, re.I) for p in fields.get("must", [])),
        must_not=tuple(re.compile(p, re.I) for p in fields.get("must_not", [])),
        max_words=fields.get("max_words", 50),
    )


def test_a_missing_fact_fails() -> None:
    assert ca.failures("Russell won.", _one(must=["Verstappen"])) == [
        "doesn't say /Verstappen/"
    ]


def test_a_claim_it_must_not_make_fails_case_blind() -> None:
    assert ca.failures("He won in 2023.", _one(must_not=[r"\b2023\b"])) == [
        "says '2023' (must not: /\\b2023\\b/)"
    ]
    assert ca.failures("VERSTAPPEN won.", _one(must=["verstappen"])) == []


def test_a_long_answer_fails_and_marks_dont_count_as_words() -> None:
    check = _one(max_words=5)
    assert ca.failures("- **One** two, three: four five.", check) == []
    assert ca.failures("One two three four five six.", check) == [
        "6 words, over the cap of 5"
    ]
    # A time, a contraction and a hyphenated word are one word each
    assert ca.word_count("He isn't season-closing in 1:51:15.281") == 5


def test_a_heading_fails_but_bold_inside_a_sentence_doesnt() -> None:
    check = _one()
    assert ca.failures("## Summary\nVerstappen won.", check) == ["heading '## Summary'"]
    assert ca.failures("**Winner:**\nVerstappen won.", check) == [
        "heading '**Winner:**'"
    ]
    assert ca.failures("**Verstappen** won from **P4**.", check) == []
    assert ca.failures("**Winner:** Verstappen.\n#1 again.", check) == []


def test_curly_quotes_and_unicode_hyphens_read_as_ascii() -> None:
    check = _one(must_not=["isn't in the data", "one-two"])
    assert ca.failures("That isn\u2019t in the data.", check) == [
        "says \"isn't in the data\" (must not: /isn't in the data/)"
    ]
    for hyphen in ("\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015"):
        assert ca.failures(f"A one{hyphen}two.", check) != []


@pytest.mark.parametrize("answer", ["", "   \n  "])
def test_an_empty_answer_fails(answer: str) -> None:
    assert ca.failures(answer, _one(must_not=["x"])) == ["empty answer"]


# Loading a checks file


def test_a_pattern_that_doesnt_compile_is_refused(tmp_path: Path) -> None:
    path = _write(tmp_path, [_check(must=["(unclosed"])])
    with pytest.raises(ValueError, match="bad must pattern"):
        ca.load_checks(path)


@pytest.mark.parametrize(
    ("fields", "message"),
    [
        ({"must": [""]}, "matches anything"),
        ({"must_not": "Monza"}, "must be a list"),
        ({"max_words": 0}, "at least 1"),
        ({"max_words": True}, "whole number"),
        ({"question": " "}, "no question"),
        ({"id": ""}, "without an id"),
    ],
)
def test_a_bad_check_is_refused(tmp_path: Path, fields: dict, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        ca.load_checks(_write(tmp_path, [_check(**fields)]))


def test_a_repeated_id_and_a_bad_date_are_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="used twice"):
        ca.load_checks(_write(tmp_path, [_check(), _check()]))
    with pytest.raises(ValueError):
        ca.load_checks(_write(tmp_path, [_check()], asked_on="Dec 11"))
    with pytest.raises(ValueError, match="asked_on"):
        ca.load_checks(_write(tmp_path, [_check()], asked_on=None))
    with pytest.raises(ValueError, match="non-empty"):
        ca.load_checks(_write(tmp_path, []))


# What a run spends


def test_the_groq_tokens_add_up_by_model() -> None:
    from types import SimpleNamespace

    from app.llm.groq import _log_usage

    usage = ca.GroqUsage()
    log = logging.getLogger("app.llm.groq")
    level = log.level
    log.setLevel(logging.INFO)
    log.addHandler(usage)
    try:
        for model, total in (("big", 3200), ("small", 900), ("big", 2800)):
            _log_usage(
                model,
                SimpleNamespace(
                    prompt_tokens=1, completion_tokens=1, total_tokens=total
                ),
            )
        _log_usage("big", None)  # no usage reported: nothing logged
        log.info("something else %s", "entirely")
    finally:
        log.removeHandler(usage)
        log.setLevel(level)
    assert usage.lines() == [
        "big: 6,000 tokens in 2 requests",
        "small: 900 tokens in 1 request",
    ]
