"""Which race a question from any page is about, and whether it asks how it went. On
the shipped lap facts: the seasons' real race names are what can mislead."""

from dataclasses import replace

import pytest

from app.rag.entities import EntityLinker
from app.rag.how_it_went import AskedRace, asked_race, laps_for
from app.rag.race_calendar import season_rounds
from app.replay.digest import DATA_DIR
from app.schedule import PAST_SCHEDULES


def _asked(season: int, circuit: str, latest: bool = False, driver: bool = True):
    return AskedRace(season=season, circuit=circuit, latest=latest, driver=driver)


def _told(question: str, race: AskedRace | None) -> tuple[int, int] | None:
    laps = laps_for(question, race)
    return (laps.season, laps.round) if laps else None


def _linked(wanted: dict, **given) -> dict:
    """What the linker says of a question, as far as it's read here."""
    said = {
        "latest_race": False,
        "circuit_records": None,
        "entities": {"drivers": [], "circuits": []},
        "circuits_said": [],
    }
    return {"metadata_filter": wanted, **said, **given}


def test_a_circuit_and_a_season_are_a_race() -> None:
    monza = {"circuit_ref": "monza", "season": 2025}
    assert asked_race(_linked(monza)) == _asked(2025, "monza", driver=False)
    drove = _linked(monza, entities={"drivers": ["norris"], "circuits": ["monza"]})
    assert asked_race(drove) == replace(
        _asked(2025, "monza"), circuits=frozenset({"monza"})
    )
    for wanted in ({}, {"circuit_ref": "monza"}, {"driver_ref": "norris"}):
        assert asked_race(_linked(wanted)) is None


def test_a_season_the_classifier_guessed_is_no_race() -> None:
    # "How did Verstappen win at Monza?": he won there in 2022, 2023 and 2025
    monza = {"circuit_ref": "monza", "season": 2023}
    assert asked_race(_linked(monza, circuit_records="monza")) is None
    # The linker's own latest race is no guess, though its circuit's page comes too
    latest = _linked(monza, circuit_records="monza", latest_race=True)
    assert asked_race(latest) == _asked(2023, "monza", latest=True, driver=False)


def test_every_race_with_laps_is_on_its_seasons_calendar() -> None:
    files = sorted(DATA_DIR.glob("*/*.json"))
    assert files
    for file in files:
        season = int(file.parent.name)
        rounds = season_rounds(season) or season_rounds(season, PAST_SCHEDULES)
        assert int(file.stem) in {r.round for r in rounds}, file


@pytest.mark.parametrize(
    ("question", "race", "told"),
    [
        (
            "How did Verstappen win the 2025 Italian GP?",
            _asked(2025, "monza"),
            (2025, 16),
        ),
        # No race by that name: the season's one at the circuit
        ("How did Verstappen win at Monza in 2025?", _asked(2025, "monza"), (2025, 16)),
        (
            "How did Verstappen win the 2025 Monza GP?",
            _asked(2025, "monza"),
            (2025, 16),
        ),
        # Barcelona had a race of its own in 2026; the Spanish one was in Madrid
        (
            "How did Antonelli win the 2026 Spanish Grand Prix?",
            _asked(2026, "catalunya"),
            (2026, 14),
        ),
        ("How was the 2026 Barcelona GP won?", _asked(2026, "catalunya"), (2026, 7)),
        # Run at Sepang, so the question's circuit has no race that season
        (
            "How did Verstappen win the 2026 Bahrain GP?",
            _asked(2026, "bahrain"),
            (2026, 16),
        ),
        # Without a year it's the latest of that name, wherever it was run
        (
            "How did Verstappen win the Bahrain Grand Prix?",
            _asked(2025, "bahrain", latest=True),
            (2026, 16),
        ),
        # An old name for a race still run mustn't bring back the last one called so
        (
            "How did Verstappen win the Mexican Grand Prix?",
            _asked(2026, "rodriguez", latest=True),
            (2026, 19),
        ),
        # A circuit's second race, whose name went with it
        (
            "How did Perez win the Sakhir Grand Prix?",
            _asked(2025, "bahrain", latest=True),
            (2020, 16),
        ),
        (
            "How did Verstappen win the Styrian Grand Prix?",
            _asked(2026, "red_bull_ring", latest=True),
            (2021, 8),
        ),
        (
            "How did Verstappen win the 70th Anniversary Grand Prix?",
            _asked(2026, "silverstone", latest=True),
            (2020, 5),
        ),
        # Two races at one circuit, told apart by name or not at all
        (
            "How did Hamilton win the 2020 British GP?",
            _asked(2020, "silverstone"),
            (2020, 4),
        ),
        (
            "How did Verstappen win the 70th Anniversary GP in 2020?",
            _asked(2020, "silverstone"),
            (2020, 5),
        ),
        (
            "How did Verstappen win at Silverstone in 2020?",
            _asked(2020, "silverstone"),
            None,
        ),
        (
            "How did Leclerc win in Spielberg in 2020?",
            _asked(2020, "red_bull_ring"),
            None,
        ),
        # Two races in one question
        (
            "Why was the 2025 Monaco Grand Prix slower than the 2024 one?",
            _asked(2025, "monaco"),
            None,
        ),
        (
            "Why was last year's Monaco Grand Prix slower than 2024's?",
            _asked(2024, "monaco"),
            None,
        ),
        (
            "How did Hamilton win the 2020 British GP and Verstappen the other race?",
            _asked(2020, "silverstone"),
            None,
        ),
        (
            "How did Perez win the Sakhir Grand Prix a week after the Bahrain GP?",
            _asked(2025, "bahrain", latest=True),
            None,
        ),
        (
            "How did Verstappen win both the Styrian and Austrian Grand Prix in 2021?",
            _asked(2021, "red_bull_ring"),
            None,
        ),
        (
            "When did Ferrari last win the Monaco Grand Prix?",
            _asked(2026, "monaco", latest=True),
            None,
        ),
        (
            "Why did Norris win the 2025 Monaco Grand Prix and not the Spanish GP?",
            _asked(2025, "monaco"),
            None,
        ),
        (
            "How did Perez win the 2020 Sakhir Grand Prix?",
            _asked(2020, "bahrain"),
            (2020, 16),
        ),
        ("How did Hamilton win the 2024 Mars Grand Prix?", _asked(2024, "mars"), None),
        (
            "How did Moss win the 1955 British Grand Prix?",
            _asked(1955, "aintree"),
            None,
        ),
    ],
)
def test_a_race_goes_by_its_name_first(
    question: str, race: AskedRace, told: tuple[int, int] | None
) -> None:
    assert _told(question, race) == told


@pytest.mark.parametrize(
    ("question", "told"),
    [
        # The race's name stands for one circuit, and it was run at another
        ("How did Verstappen win the 2026 Bahrain Grand Prix at Sepang?", (2026, 16)),
        ("How did Verstappen win the Bahrain GP at Sepang in 2026?", (2026, 16)),
        ("How did Piastri win the 2025 Bahrain Grand Prix?", (2025, 4)),
        # Two circuits are two races
        ("How did the 2025 Bahrain GP and the race at Sepang go?", None),
        ("How did Verstappen win at Sepang and at Sakhir in 2026?", None),
    ],
)
def test_a_second_circuit_counts_unless_its_the_races_own(
    question: str, told: tuple[int, int] | None
) -> None:
    linker = EntityLinker.from_rows(
        [
            {"category": "race", "season": 2026, "round": 16, "circuit_ref": "sepang"},
            {"category": "race", "season": 2025, "round": 4, "circuit_ref": "bahrain"},
        ],
        [],
        [],
        [
            {
                "ref": "bahrain",
                "name": "Bahrain International Circuit",
                "location": "Sakhir",
                "country": "Bahrain",
            },
            {
                "ref": "sepang",
                "name": "Sepang International Circuit",
                "location": "Kuala Lumpur",
                "country": "Malaysia",
            },
        ],
    )
    for circuit in ("bahrain", "sepang"):
        season = 2025 if "2025" in question else 2026
        intent = {"metadata_filter": {"circuit_ref": circuit, "season": season}}
        assert _told(question, asked_race(linker.link(intent, question))) == told


def test_a_circuit_with_a_race_of_its_own_is_another_race() -> None:
    # In 2026 the Spanish Grand Prix was Madrid's, and Barcelona had one too
    both = frozenset({"madring", "catalunya"})
    for circuit in both:
        race = replace(_asked(2026, circuit), circuits=both)
        for question in (
            "How did Antonelli win the 2026 Spanish GP and Hamilton at Barcelona?",
            "How did the 2026 Spanish GP in Madrid compare with Barcelona?",
        ):
            assert _told(question, race) is None
        # The classifier's old circuit for the name isn't one the question says
        question = "How did Antonelli win the 2026 Spanish GP in Madrid?"
        race = replace(race, said=frozenset({"madring"}))
        assert _told(question, race) == (2026, 14)
        # Said another way than its race's name
        question = "How did Antonelli win the 2026 Spanish GP and lose at Catalunya?"
        assert _told(question, replace(race, said=both)) is None


def test_a_circuit_the_question_says_is_never_overruled_by_a_name() -> None:
    race = replace(_asked(2025, "monza"), said=frozenset({"monza"}))
    question = "How did Verstappen win at Monza and lose the Dutch GP in 2025?"
    assert _told(question, race) is None
    # Nor by a circuit only the classifier gave: Blanchimont is a corner at Spa
    race = replace(_asked(2025, "monaco"), said=frozenset({"spa"}))
    question = "How did Verstappen pass Norris at Blanchimont in the 2025 GP?"
    assert _told(question, race) is None


def test_the_linker_says_which_circuits_the_question_names() -> None:
    linker = EntityLinker.from_rows(
        [
            {"category": "race", "season": 2026, "round": 14, "circuit_ref": "madring"},
            {
                "category": "race",
                "season": 2026,
                "round": 7,
                "circuit_ref": "catalunya",
            },
        ],
        [],
        [],
        [
            {"ref": "madring", "name": "Madring", "location": "Madrid"},
            {
                "ref": "catalunya",
                "name": "Circuit de Catalunya",
                "location": "Montmelo",
            },
        ],
    )
    question = "How did Antonelli win the 2026 Spanish GP in Madrid?"
    # The classifier's own answer for the name: the circuit it used to be at
    intent = {
        "metadata_filter": {"circuit_ref": "catalunya", "season": 2026},
        "entities": {"circuits": ["catalunya"]},
    }
    linked = linker.link(intent, question)
    assert linked["circuits_said"] == ["madring"]
    assert set(linked["entities"]["circuits"]) == {"madring", "catalunya"}
    assert _told(question, asked_race(linked)) == (2026, 14)


def test_a_season_no_one_has_seen_is_no_race_and_costs_nothing() -> None:
    # The season can be a number the classifier made up
    asked = _asked(2_000_000_000, "monza")
    assert _told("How did Verstappen win the 2025 Monza GP?", asked) is None
    assert _told("How did Verstappen win the 2025 Italian GP?", asked) is None


def test_a_question_about_the_track_is_about_no_race() -> None:
    for question in (
        "Why is overtaking so easy at Monza in 2025?",
        "Why is Monza hard on tyres for the 2025 cars?",
    ):
        assert _told(question, _asked(2025, "monza", driver=False)) is None
    assert (
        _told("Why was the 2025 Monza race so quick?", _asked(2025, "monza"))
        is not None
    )


def test_the_latest_race_is_only_for_a_question_about_one_thats_been_run() -> None:
    monaco = _asked(2026, "monaco", latest=True)
    for question in (
        "What tyres work best at the Monaco Grand Prix?",
        "How can Norris win the Monaco Grand Prix from tenth?",
    ):
        assert _told(question, monaco) is None, question
    assert _told("What tyres did Norris use at the Monaco GP?", monaco) == (2026, 6)


HOW = [
    "How did Verstappen win the Italian Grand Prix from fourth?",
    "Tell me how Verstappen won the 2025 Italian Grand Prix",
    "Explain how Max Verstappen won the 2025 Italian Grand Prix",
    "What tires did Verstappen use at the 2025 Italian GP?",
    "What tyres did Verstappen use at the 2025 Italian GP?",
    "Why did Norris stop so late at the Italian GP?",
    "Who led the most laps at the Italian GP?",
    "What happened at the 2025 Italian Grand Prix?",
    # A pole that's only where the race began
    "How did Verstappen win the 2025 Italian GP from pole?",
    "How did Verstappen win the 2025 Italian GP after taking pole?",
    "How did Norris get past the pole sitter at the 2025 Italian GP?",
    "How did Norris lose the lead from pole at the 2025 Italian GP?",
    "How did Verstappen go from pole to the flag at the 2025 Italian GP?",
    "How did Norris lose the lead to pole sitter Verstappen at the 2025 Italian GP?",
    "How did the driver who started last win the 2025 Italian GP?",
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
    "What happened in quali for the 2025 Italian Grand Prix?",
    "What happened in Q3 at the 2025 Italian GP?",
    "What happened in FP2 at the 2025 Italian GP?",
    "How did Verstappen take pole at the 2025 Italian GP?",
    "How did Verstappen get his first pole at the 2025 Italian GP?",
    "How did Verstappen beat Norris to pole at the 2025 Italian GP?",
    "How did Verstappen end up on pole for the 2025 Italian GP?",
    "How was pole position won, and how did Norris lose pole at the 2025 Italian GP?",
    "How quick was the pole lap at the 2025 Italian GP?",
]


def test_laps_come_only_with_a_question_about_how_it_went() -> None:
    for question in HOW:
        assert _told(question, _asked(2025, "monza")) == (2025, 16), question
        assert _told(question, None) is None
    for question in NOT_HOW:
        assert _told(question, _asked(2025, "monza")) is None, question
