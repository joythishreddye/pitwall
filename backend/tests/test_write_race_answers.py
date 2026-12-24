"""The homepage's saved answers (scripts/write_race_answers.py): what the script
reads from a race's document, the question it files an answer under, and which
answers it keeps. No network: main() and the model aren't run."""

import importlib.util
import json
import sys
from pathlib import Path

import pytest

_BACKEND = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "write_race_answers", _BACKEND / "scripts" / "write_race_answers.py"
)
wa = importlib.util.module_from_spec(_spec)
# Its dataclass looks its module up by name while the file runs
sys.modules["write_race_answers"] = wa
_spec.loader.exec_module(wa)

RACES = wa.with_stories(
    [wa.read_race(path) for path in sorted(wa.RACES_DIR.glob("2026-r*.md"))]
)
MONZA = next(race for race in RACES if race.round == 13)
GOOD = (
    "Andrea Kimi Antonelli started 19th on the grid and finished 3.857 seconds "
    "ahead of George Russell. Charles Leclerc, who started third, retired, and it "
    "was Antonelli's seventh win of 2026."
)


def test_reads_every_race_of_the_season_in_round_order():
    assert [race.round for race in RACES] == list(range(1, 24))
    assert (MONZA.winner, MONZA.grid) == ("Andrea Kimi Antonelli", 19)


@pytest.mark.parametrize(
    ("grid", "place"),
    [
        (0, "the pit lane"),
        (1, "pole"),
        (2, "second"),
        (10, "tenth"),
        (11, "11th"),
        (19, "19th"),
        (21, "21st"),
        (22, "22nd"),
        (None, None),
    ],
)
def test_says_a_grid_place_as_the_homepage_does(grid, place):
    assert wa.grid_place(grid) == place


def test_asks_the_track_s_own_question():
    assert (
        wa.question(MONZA) == "How did Antonelli win the Italian Grand Prix from 19th?"
    )


def test_counts_wins_and_streaks_over_the_season():
    told = {race.round: race.facts.split("Worth telling:")[1] for race in RACES}
    assert "Antonelli's fourth win of 2026" in told[5]
    assert "Antonelli's fourth win in a row" in told[5]
    assert "George Russell, who started from pole, retired." in told[5]
    # Austria's Russell win broke the run
    assert "in a row" not in told[10]
    assert "Max Verstappen gained 19 places" in told[20]


def test_keeps_a_good_answer():
    assert wa.problems(GOOD, MONZA) == []


@pytest.mark.parametrize(
    ("was", "now", "reason"),
    [
        ("3.857 seconds", "3.587 seconds", "aren't in the facts: 3.587"),
        ("3.857 seconds", "a few seconds", "the winning gap in figures, 3.857"),
        ("19th on the grid", "well back", "from 19th"),
        ("Andrea Kimi Antonelli started", "Antonelli started", "full name"),
        ("Charles Leclerc", "Carlos Sainz", "names aren't in the facts: Sainz"),
        ("seventh win", "eighth win", "counts the wins wrongly: eighth"),
        ("finished 3.857", "held on to finish 3.857", "'held on'"),
        ("George Russell.", "George Russell, another second back.", "'another'"),
        ("19th on the grid", "P19, 19th on the grid", "a place like P2"),
    ],
)
def test_refuses_what_the_document_does_not_show(was, now, reason):
    assert was in GOOD
    found = "; ".join(wa.problems(GOOD.replace(was, now), MONZA))
    assert reason in found


def test_refuses_an_answer_too_short_or_too_long():
    assert "words" in wa.problems("Andrea Kimi Antonelli won from 19th.", MONZA)[0]
    assert "words" in wa.problems(GOOD + " " + GOOD + " " + GOOD, MONZA)[0]


def test_puts_numbers_past_ten_in_figures():
    said = "He gained fourteen places from Twenty-second to nineteenth, his second win."
    assert (
        wa.in_figures(said) == "He gained 14 places from 22nd to 19th, his second win."
    )


def test_every_saved_answer_still_passes_against_its_race():
    saved = json.loads(wa.OUT_PATH.read_text())["2026"]
    assert list(saved) == [wa.question(race) for race in RACES]
    for race in RACES:
        assert wa.problems(saved[wa.question(race)], race) == [], race.name
