"""Which race a question from any page is about, and whether it asks how it went. On
the shipped lap facts: the seasons' real race names are what can mislead."""

import pytest

from app.rag.how_it_went import AskedRace, asked_race, laps_for
from app.rag.retriever import RetrievedChunk


def _race(season: int, rnd: int, circuit: str, category: str = "race"):
    return RetrievedChunk(
        content="## Podium",
        metadata={
            "category": category,
            "season": season,
            "round": rnd,
            "circuit_ref": circuit,
        },
        similarity=0.8,
        source=f"races/{season}-r{rnd:02d}-{circuit}.md",
    )


def _asked(season: int, *here: int, latest: bool = False, driver: bool = True):
    return AskedRace(season=season, here=here, latest=latest, driver=driver)


def _told(question: str, race: AskedRace | None) -> tuple[int, int] | None:
    laps = laps_for(question, race)
    return (laps.season, laps.round) if laps else None


def test_a_circuit_and_a_season_are_a_race() -> None:
    chunks = [
        _race(2024, 16, "monza"),
        _race(2025, 16, "monza"),
        _race(2025, 16, "monza"),
        _race(2025, 4, "bahrain"),
        _race(2025, 9, "monza", category="circuits"),
    ]
    monza = {"circuit_ref": "monza", "season": 2025}
    assert asked_race(chunks, monza, latest=True, driver=False) == AskedRace(
        season=2025, here=(16,), latest=True, driver=False
    )
    for wanted in ({}, {"circuit_ref": "monza"}, {"season": 2025}, {"season": "2025"}):
        assert asked_race(chunks, wanted, latest=False, driver=True) is None


@pytest.mark.parametrize(
    ("question", "race", "told"),
    [
        ("How did Verstappen win the 2025 Italian GP?", _asked(2025, 16), (2025, 16)),
        # No race by that name: the season's one at the circuit
        ("How did Verstappen win at Monza in 2025?", _asked(2025, 16), (2025, 16)),
        ("How did Verstappen win the 2025 Monza GP?", _asked(2025, 16), (2025, 16)),
        # Barcelona had a race of its own in 2026; the Spanish one was in Madrid
        (
            "How did Antonelli win the 2026 Spanish Grand Prix?",
            _asked(2026, 7),
            (2026, 14),
        ),
        ("How was the 2026 Barcelona GP won?", _asked(2026, 7), (2026, 7)),
        # Run at Sepang, so the question's circuit has no race that season
        ("How did Verstappen win the 2026 Bahrain GP?", _asked(2026), (2026, 16)),
        # Without a year it's the latest of that name, wherever it was run
        (
            "How did Verstappen win the Bahrain Grand Prix?",
            _asked(2025, 4, latest=True),
            (2026, 16),
        ),
        # An old name for a race still run mustn't bring back the last one called so
        (
            "How did Verstappen win the Mexican Grand Prix?",
            _asked(2026, 19, latest=True),
            (2026, 19),
        ),
        # Two races at one circuit, told apart by name or not at all
        ("How did Hamilton win the 2020 British GP?", _asked(2020, 4, 5), (2020, 4)),
        (
            "How did Verstappen win the 70th Anniversary GP in 2020?",
            _asked(2020, 4),
            (2020, 5),
        ),
        ("How did Verstappen win at Silverstone in 2020?", _asked(2020, 4, 5), None),
        # Two races in one question
        (
            "Why did Norris win the 2025 Monaco Grand Prix and not the Spanish GP?",
            _asked(2025, 8),
            None,
        ),
        ("How did Perez win the 2020 Sakhir Grand Prix?", _asked(2020, 15), (2020, 16)),
        ("How did Hamilton win the 2024 Mars Grand Prix?", _asked(2024), None),
        ("How did Moss win the 1955 British Grand Prix?", _asked(1955, 6), None),
    ],
)
def test_a_race_goes_by_its_name_first(
    question: str, race: AskedRace, told: tuple[int, int] | None
) -> None:
    assert _told(question, race) == told


def test_a_question_about_the_track_is_about_no_race() -> None:
    for question in (
        "Why is overtaking so easy at Monza in 2025?",
        "Why is Monza hard on tyres for the 2025 cars?",
    ):
        assert _told(question, _asked(2025, 16, driver=False)) is None
    assert _told("Why was the 2025 Monza race so quick?", _asked(2025, 16)) is not None


HOW = [
    "How did Verstappen win the Italian Grand Prix from fourth?",
    "Tell me how Verstappen won the 2025 Italian Grand Prix",
    "Explain how Max Verstappen won the 2025 Italian Grand Prix",
    "What tires did Verstappen use at the 2025 Italian GP?",
    "What tyres did Verstappen use at the 2025 Italian GP?",
    "Why did Norris stop so late at the Italian GP?",
    "Who led the most laps at the Italian GP?",
    "What happened at the 2025 Italian Grand Prix?",
]
NOT_HOW = [
    "Who won the 2025 Italian Grand Prix?",
    "When was the 2025 Italian Grand Prix?",
    "Who was on the podium at the Italian GP in 2025?",
    "How many points did Norris score at the 2025 Italian GP?",
    # The laps are the Grand Prix's
    "How did Norris win the sprint before the 2025 Italian GP?",
    "How did Verstappen qualify for the 2025 Italian GP?",
    "What happened in qualifying for the 2025 Italian Grand Prix?",
]


def test_laps_come_only_with_a_question_about_how_it_went() -> None:
    for question in HOW:
        assert _told(question, _asked(2025, 16)) == (2025, 16), question
        assert _told(question, None) is None
    for question in NOT_HOW:
        assert _told(question, _asked(2025, 16)) is None, question
