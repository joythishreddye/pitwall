"""EntityLinker: repairing classifier refs against the knowledge-base catalog.

Each case mirrors a miss from the first eval baseline (2026-11-01).
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime

import pytest

from app.rag.entities import EntityLinker

KB = [
    {"driver_ref": "norris", "constructor_ref": "mclaren"},
    {"driver_ref": "piastri", "constructor_ref": "mclaren"},
    {"driver_ref": "bearman", "constructor_ref": "haas"},
    {"driver_ref": "arvid_lindblad", "constructor_ref": "rb"},
    {"driver_ref": "max_verstappen", "constructor_ref": "red_bull"},
    {"constructor_ref": "cadillac"},
    {"circuit_ref": "marina_bay"},
    {"circuit_ref": "madring"},
    {"circuit_ref": "catalunya"},
    {"circuit_ref": "suzuka"},
    {"category": "regulations"},
]
DRIVERS = [
    {"ref": "norris", "forename": "Lando", "surname": "Norris"},
    {"ref": "piastri", "forename": "Oscar", "surname": "Piastri"},
    {"ref": "bearman", "forename": "Oliver", "surname": "Bearman"},
    {"ref": "arvid_lindblad", "forename": "Arvid", "surname": "Lindblad"},
    {"ref": "max_verstappen", "forename": "Max", "surname": "Verstappen"},
    # No knowledge doc, so it must not claim the "verstappen" alias
    {"ref": "verstappen", "forename": "Jos", "surname": "Verstappen"},
]
TEAMS = [
    {"ref": "mclaren", "name": "McLaren"},
    {"ref": "haas", "name": "Haas F1 Team"},
    {"ref": "rb", "name": "RB F1 Team"},
    {"ref": "red_bull", "name": "Red Bull"},
    {"ref": "cadillac", "name": "Cadillac"},
]
CIRCUITS = [
    {
        "ref": "marina_bay",
        "name": "Marina Bay Street Circuit",
        "location": "Marina Bay",
        "country": "Singapore",
    },
    {"ref": "madring", "name": "Madring", "location": "Madrid", "country": "Spain"},
    {
        "ref": "catalunya",
        "name": "Circuit de Barcelona-Catalunya",
        "location": "Montmeló",
        "country": "Spain",
    },
    {
        "ref": "suzuka",
        "name": "Suzuka Circuit",
        "location": "Suzuka",
        "country": "Japan",
    },
]


def _linker() -> EntityLinker:
    return EntityLinker.from_rows(KB, DRIVERS, TEAMS, CIRCUITS)


def _intent(
    metadata_filter: dict | None = None,
    drivers: list[str] | None = None,
    teams: list[str] | None = None,
) -> dict:
    return {
        "intent": "factual",
        "entities": {
            "drivers": drivers or [],
            "teams": teams or [],
            "circuits": [],
            "seasons": [],
        },
        "metadata_filter": metadata_filter or {},
    }


def test_full_name_refs_become_knowledge_base_refs() -> None:
    out = _linker().link(
        _intent({"driver_ref": "oliver_bearman"}, ["oliver_bearman"]),
        "Tell me about Oliver Bearman.",
    )
    assert out["metadata_filter"] == {"driver_ref": "bearman"}
    assert out["entities"]["drivers"] == ["bearman"]


def test_drivers_the_classifier_missed_are_found_by_name() -> None:
    # The classifier doesn't know the 2026 rookies; an unambiguous name is enough
    out = _linker().link(_intent(), "Who is Arvid Lindblad?")
    assert out["metadata_filter"] == {"driver_ref": "arvid_lindblad"}
    assert out["entities"]["drivers"] == ["arvid_lindblad"]


def test_teams_the_classifier_missed_are_found_by_name() -> None:
    out = _linker().link(_intent(), "How is Cadillac doing in its first F1 season?")
    assert out["metadata_filter"] == {"constructor_ref": "cadillac"}
    assert out["entities"]["teams"] == ["cadillac"]


def test_two_drivers_found_by_name_make_a_comparison() -> None:
    out = _linker().link(_intent(), "Who is faster, Norris or Piastri?")
    assert out["metadata_filter"] == {}
    assert set(out["entities"]["drivers"]) == {"norris", "piastri"}


def test_country_maps_to_its_only_circuit_and_keeps_the_season() -> None:
    out = _linker().link(
        _intent({"circuit_ref": "singapore", "season": 2026}),
        "Who retired from the 2026 Singapore Grand Prix?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "marina_bay", "season": 2026}


def test_a_country_with_two_circuits_is_not_an_alias() -> None:
    out = _linker().link(_intent({"circuit_ref": "spain"}), "Racing in Spain")
    assert out["metadata_filter"] == {}


def test_city_names_resolve_to_circuits() -> None:
    intent = _intent()
    intent["entities"]["circuits"] = ["Madrid"]
    out = _linker().link(intent, "Who won the first Grand Prix in Madrid?")
    assert out["metadata_filter"] == {"circuit_ref": "madring"}


def test_circuits_the_classifier_missed_are_found_by_name_or_city() -> None:
    linker = _linker()
    for question in (
        "Who won the first Grand Prix at Madring in Madrid?",
        "Who won the first Grand Prix in Madrid?",
    ):
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {"circuit_ref": "madring"}, question
        assert out["entities"]["circuits"] == ["madring"], question


def test_category_only_filters_are_dropped() -> None:
    out = _linker().link(
        _intent({"category": "explainers"}), "What are parc ferme rules?"
    )
    assert out["metadata_filter"] == {}


def test_season_is_dropped_from_profile_filters() -> None:
    out = _linker().link(
        _intent({"driver_ref": "norris", "season": 2026}, ["norris"]),
        "How many points has Norris scored in 2026?",
    )
    assert out["metadata_filter"] == {"driver_ref": "norris"}


def test_comparisons_use_entity_searches_instead_of_a_filter() -> None:
    out = _linker().link(
        _intent({}, ["lando_norris", "oscar_piastri"]),
        "Compare Lando Norris and Oscar Piastri in 2026.",
    )
    assert out["metadata_filter"] == {}
    assert out["entities"]["drivers"] == ["norris", "piastri"]


def test_race_questions_filter_on_the_circuit_and_keep_the_driver_as_entity() -> None:
    out = _linker().link(
        _intent(
            {"driver_ref": "max_verstappen", "circuit_ref": "suzuka", "season": 2026},
            ["max_verstappen"],
        ),
        "How did Verstappen do at Suzuka in 2026?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "suzuka", "season": 2026}
    assert out["entities"]["drivers"] == ["max_verstappen"]


def test_refs_without_knowledge_docs_are_dropped() -> None:
    out = _linker().link(_intent({"driver_ref": "senna"}), "How good was Senna?")
    assert out["metadata_filter"] == {}


def test_surnames_point_at_the_driver_with_a_knowledge_doc() -> None:
    out = _linker().link(
        _intent({"driver_ref": "Verstappen"}), "What were Verstappen's recent results?"
    )
    assert out["metadata_filter"] == {"driver_ref": "max_verstappen"}


def test_country_mentions_are_not_entities() -> None:
    # Countries only repair names the classifier gives; a scan ignores them
    linker = EntityLinker.from_rows(
        [*KB, {"circuit_ref": "shanghai"}],
        DRIVERS,
        TEAMS,
        [
            *CIRCUITS,
            {
                "ref": "shanghai",
                "name": "Shanghai International Circuit",
                "location": "Shanghai",
                "country": "China",
            },
        ],
    )
    for question in (
        "Is China a big market for F1?",
        "Is Singapore a big market for F1?",
    ):
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {}, question
        assert out["entities"]["circuits"] == [], question


def _circuit_linker() -> EntityLinker:
    extra = [
        {
            "ref": "monaco",
            "name": "Circuit de Monaco",
            "location": "Monte-Carlo",
            "country": "Monaco",
        },
        {
            "ref": "bahrain",
            "name": "Bahrain International Circuit",
            "location": "Sakhir",
            "country": "Bahrain",
        },
        {
            "ref": "villeneuve",
            "name": "Circuit Gilles Villeneuve",
            "location": "Montreal",
            "country": "Canada",
        },
        {
            "ref": "americas",
            "name": "Circuit of the Americas",
            "location": "Austin",
            "country": "USA",
        },
    ]
    return EntityLinker.from_rows(
        [*KB, *({"circuit_ref": c["ref"]} for c in extra), {"driver_ref": "leclerc"}],
        [*DRIVERS, {"ref": "leclerc", "forename": "Charles", "surname": "Leclerc"}],
        TEAMS,
        [*CIRCUITS, *extra],
    )


def test_places_that_are_also_countries_or_people_need_a_race_name() -> None:
    linker = _circuit_linker()
    for question in (
        "Is Monaco expensive to visit?",
        "Is Bahrain a big market for F1?",
        "What did Jacques Villeneuve win?",
        "How popular is F1 across the Americas?",
    ):
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {}, question
        assert out["entities"]["circuits"] == [], question


def test_a_race_name_or_circuit_name_is_enough() -> None:
    linker = _circuit_linker()
    cases = {
        # A year in the question becomes the season (#42)
        "Who won the 2025 Monaco Grand Prix?": {
            "circuit_ref": "monaco",
            "season": 2025,
        },
        "Who won the Bahrain Grand Prix that was held in Malaysia in 2026?": {
            "circuit_ref": "bahrain",
            "season": 2026,
        },
        "Is the Singapore GP hard on brakes?": {"circuit_ref": "marina_bay"},
        "Who won in Monte Carlo?": {"circuit_ref": "monaco"},
        "What makes Circuit Gilles Villeneuve tricky?": {"circuit_ref": "villeneuve"},
    }
    for question, expected in cases.items():
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == expected, question


def test_a_country_in_passing_leaves_the_classifier_filter_alone() -> None:
    out = _circuit_linker().link(
        _intent({"driver_ref": "leclerc"}, ["leclerc"]), "Is Leclerc from Monaco?"
    )
    assert out["metadata_filter"] == {"driver_ref": "leclerc"}


def test_aston_alone_is_not_aston_martin() -> None:
    linker = EntityLinker.from_rows(
        [*KB, {"constructor_ref": "aston_martin"}],
        DRIVERS,
        [*TEAMS, {"ref": "aston_martin", "name": "Aston Martin"}],
        CIRCUITS,
    )
    assert linker.link(_intent(), "Did Aston Villa win?")["entities"]["teams"] == []
    for intent, question in (
        (_intent(), "How is Aston Martin doing?"),
        (_intent(teams=["Aston"]), "How is Aston doing?"),
    ):
        out = linker.link(intent, question)
        assert out["metadata_filter"] == {"constructor_ref": "aston_martin"}, question


def _stroll_linker() -> EntityLinker:
    return EntityLinker.from_rows(
        [*KB, {"driver_ref": "stroll"}, {"circuit_ref": "monza"}],
        [*DRIVERS, {"ref": "stroll", "forename": "Lance", "surname": "Stroll"}],
        TEAMS,
        [*CIRCUITS, {"ref": "monza", "name": "Monza", "location": "Monza"}],
    )


def test_surnames_that_are_everyday_words_are_not_scanned() -> None:
    out = _stroll_linker().link(_intent(), "Is a stroll around Monza worth it?")
    assert out["entities"]["drivers"] == []
    assert out["metadata_filter"] == {"circuit_ref": "monza"}


def test_drivers_with_everyday_surnames_are_still_found() -> None:
    linker = _stroll_linker()
    named = linker.link(_intent({}, ["Stroll"]), "How is Stroll doing this year?")
    assert named["metadata_filter"] == {"driver_ref": "stroll"}
    by_full_name = linker.link(_intent(), "Who is Lance Stroll?")
    assert by_full_name["metadata_filter"] == {"driver_ref": "stroll"}


def test_circuit_phrases_are_not_rescanned_as_teams() -> None:
    linker = EntityLinker.from_rows(
        [*KB, {"circuit_ref": "red_bull_ring"}],
        DRIVERS,
        TEAMS,
        [*CIRCUITS, {"ref": "red_bull_ring", "name": "Red Bull Ring"}],
    )
    out = linker.link(_intent(), "What is special about the Red Bull Ring?")
    assert out["entities"]["circuits"] == ["red_bull_ring"]
    assert out["entities"]["teams"] == []


def test_malformed_classifier_output_is_tolerated() -> None:
    bad = {"intent": "factual", "entities": "norris", "metadata_filter": ["x"]}
    out = _linker().link(bad, "How is Norris doing?")
    # The broken fields are ignored; the name in the question still links
    assert out["metadata_filter"] == {"driver_ref": "norris"}
    assert out["entities"]["drivers"] == ["norris"]


def test_a_list_of_seasons_from_the_classifier_is_ignored() -> None:
    guess = _intent({"circuit_ref": "catalunya", "season": [2023, 2024]})
    for question in (
        "Who has won at Barcelona?",
        "Who has won at Barcelona since 2018?",
        "Was the 2024 race at Barcelona the closest there since 2018?",
    ):
        out = _linker().link(guess, question)
        assert out["metadata_filter"] == {"circuit_ref": "catalunya"}, question


def test_shared_aliases_are_dropped_as_ambiguous() -> None:
    linker = EntityLinker.from_rows(
        [{"driver_ref": "a_smith"}, {"driver_ref": "b_smith"}],
        [
            {"ref": "a_smith", "forename": "Al", "surname": "Smith"},
            {"ref": "b_smith", "forename": "Bo", "surname": "Smith"},
        ],
        [],
        [],
    )
    out = linker.link(_intent(), "How fast is Smith?")
    assert out["metadata_filter"] == {}


def test_other_intent_fields_are_kept() -> None:
    out = _linker().link(_intent(), "Who is Arvid Lindblad?")
    assert out["intent"] == "factual"


def test_years_before_the_knowledge_base_skip_race_filters() -> None:
    linker = EntityLinker.from_rows(
        [*KB, {"season": 2018, "circuit_ref": "suzuka"}], DRIVERS, TEAMS, CIRCUITS
    )
    out = linker.link(
        _intent({"category": "history"}),
        "What happened between Senna and Prost at Suzuka in 1989?",
    )
    assert out["metadata_filter"] == {}
    assert out["entities"]["circuits"] == ["suzuka"]


def test_first_season_comes_from_the_knowledge_base() -> None:
    linker = EntityLinker.from_rows(
        [{"season": 1950, "circuit_ref": "monza"}], [], [], []
    )
    assert linker.first_season == 1950


# Season fallback (#42): the intent model sometimes leaves the season out
# (r26-07 on 2026-11-25), but the year is written in the question.


def test_a_year_in_the_question_fills_a_missing_season() -> None:
    out = _circuit_linker().link(
        _intent(),
        "Who won the Bahrain Grand Prix that was held in Malaysia in 2026?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "bahrain", "season": 2026}


def test_the_same_year_twice_still_fills_the_season() -> None:
    out = _linker().link(
        _intent({"circuit_ref": "suzuka"}),
        "Who won at Suzuka in 2026, and was 2026 his first win there?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "suzuka", "season": 2026}


def test_two_different_years_leave_the_season_out() -> None:
    out = _linker().link(_intent(), "Who won at Suzuka in 2025 and in 2026?")
    assert out["metadata_filter"] == {"circuit_ref": "suzuka"}


@pytest.mark.parametrize("guess", [{}, {"season": 2018}])
@pytest.mark.parametrize(
    "question",
    [
        "Who has won the most at Barcelona since 2018?",
        "Who has won the Barcelona Grand Prix since the 2018 season?",
        "Who has won the most at Barcelona since the start of 2018?",
        "Who has won the most at Barcelona since the very beginning of 2018?",
        "How often has pole won at Barcelona since early 2018?",
        "Who has won the most at Barcelona since at least 2018?",
        "Who has won at Barcelona since way back in 2018?",
        "Who has won the most at Barcelona since the year 2018?",
        "Who has won the most at Barcelona since mid-2018?",
        "Who has won at Barcelona since June 2018?",
        "How has Barcelona gone since Hamilton's 2018 win?",
        "Who has won at Barcelona since the first of June, 2018?",
        # Where the years stop, and the ones left out, are part of the range
        "Who won the most at Barcelona since 2018 until 2022?",
        "Who won the most at Barcelona since 2018, up to 2022?",
        "Who won the most at Barcelona since 2018 and up to the 2022 race?",
        "Who has won the most at Barcelona since 2018, apart from 2019?",
        "Who has won at Barcelona since 2018, not counting 2020 and 2021?",
        "Who has won the most at Barcelona since 2018, without the 2020 race?",
        "Who has won the most at Barcelona since 2018 but not 2020?",
        # When something began, or when it was, isn't a reason
        "Who has won the most at Barcelona since I started watching in 2018?",
        "Since I started watching in 2018, who has won the most at Barcelona?",
        "Who has won the most at Barcelona since we met in 2018?",
        "Since it came back in 2018, who has won the most at Barcelona?",
        "Who has won the most at Barcelona since I was at the 2018 race?",
        "Who has won at Barcelona since it last rained there in 2018?",
        "Since 2018, who has won the most at Barcelona up to 2022?",
        "Who won the most at Barcelona since the 2018 season and up to 2022?",
        "Who won the most at Barcelona since the 2018 season, up to 2022?",
        "Who has won the most at Barcelona since 2018, excluding 2020-2021?",
        "Who has won the most at Barcelona since 2018, leaving out 2020 & 2021?",
        # A wording no rule knows: the classifier didn't pick the other year either
        "Who has won the most at Barcelona since 2018, with 2020 taken away?",
        "Who has won at Barcelona since the cars with the halo came along in 2018?",
        "Who won the most at Barcelona since 2018 up to and including 2022?",
        "Who won the most at Barcelona since 2018 until June 2022?",
        "Who has won at Barcelona since 2018, except the rained-off 2021 race?",
        "Who has won the most at Barcelona since 2018, including this season?",
        "Who won the most at Barcelona since 2018 until last year?",
    ],
)
def test_since_a_year_is_every_year_from_then_on(guess: dict, question: str) -> None:
    linked = _linker().link(_intent({"circuit_ref": "catalunya"} | guess), question)

    assert linked["metadata_filter"] == {"circuit_ref": "catalunya"}
    assert not linked["latest_race"]


@pytest.mark.parametrize("guess", [{}, {"season": 2025}])
def test_since_last_year_is_that_year_and_this_one(guess: dict) -> None:
    linker = _linker()
    linker.today = lambda: date(2026, 11, 20)
    for question in (
        "Who has won at Barcelona since last year?",
        "Who has won at Barcelona since the start of last season?",
    ):
        linked = linker.link(_intent({"circuit_ref": "catalunya"} | guess), question)
        assert linked["metadata_filter"] == {"circuit_ref": "catalunya"}
        assert not linked["latest_race"]
    # On its own, and since this season began, it's still one season
    for question, season in (
        ("Who won at Barcelona last year?", 2025),
        ("Who has won at Barcelona since the start of this season?", 2026),
    ):
        linked = linker.link(_intent({"circuit_ref": "catalunya"}), question)
        assert linked["metadata_filter"]["season"] == season


def test_since_a_year_before_the_knowledge_base_searches_the_history_too() -> None:
    linked = _linker().link(
        _intent({"circuit_ref": "catalunya"}), "Who has won at Barcelona since 1990?"
    )

    assert linked["metadata_filter"] == {}


BESIDE_SINCE = [
    ("Was the 2024 race at Barcelona the closest there since 2018?", 2018),
    ("How did he manage to win the 2024 Barcelona race, a first since 2021?", 2021),
    ("What changed before the 2024 Barcelona race, the best since 2018?", 2018),
    ("Was 2024 at Barcelona the closest finish there since 2010?", 2010),
]


@pytest.mark.parametrize(("question", "since"), BESIDE_SINCE)
def test_beside_since_a_year_the_classifier_picks_too_is_the_one_asked_about(
    question: str, since: int
) -> None:
    linked = _linker().link(
        _intent({"circuit_ref": "catalunya", "season": 2024}), question
    )
    assert linked["metadata_filter"] == {"circuit_ref": "catalunya", "season": 2024}


@pytest.mark.parametrize("picked", [None, "since", 2023])
@pytest.mark.parametrize(("question", "since"), BESIDE_SINCE)
def test_beside_since_any_other_pick_searches_every_year(
    picked: str | int | None, question: str, since: int
) -> None:
    guess = {"season": since if picked == "since" else picked} if picked else {}
    linked = _linker().link(_intent({"circuit_ref": "catalunya"} | guess), question)
    # Before the knowledge base's first year, the whole history is searched
    whole = {} if since < 2018 else {"circuit_ref": "catalunya"}
    assert linked["metadata_filter"] == whole


def test_last_year_beside_since_is_still_the_year_asked_about() -> None:
    # The classifier doesn't know the date, so it's never asked to agree
    linker = _linker()
    linker.today = lambda: date(2026, 11, 20)
    guess = _intent({"circuit_ref": "catalunya"})
    for question in (
        "I've been a fan since 2018. Who won at Barcelona last year?",
        "Who won at Barcelona last year, the closest race there since 2018?",
        "Who won at Barcelona last year, in 2025, the closest there since 2018?",
    ):
        linked = linker.link(guess, question)
        assert linked["metadata_filter"]["season"] == 2025, question
    for question in (
        "Who has won at Barcelona since 2018, apart from last year?",
        "Who has won at Barcelona since 2018, not counting this season?",
        "Who has won at Barcelona since 2018, excluding the current season?",
        "Who has won at Barcelona since 2018, last year included?",
        "Who has won at Barcelona since 2018 up to the start of this season?",
        "Was last year's race at Barcelona closer than 2021's, the best since 2018?",
        "Who won at Barcelona from 2018, or since 2020 up to last year?",
    ):
        linked = linker.link(guess, question)
        assert linked["metadata_filter"] == {"circuit_ref": "catalunya"}, question


def test_since_that_means_because_keeps_its_year() -> None:
    linker = _linker()
    linker.today = lambda: date(2026, 11, 20)
    for question, season in (
        ("Since I missed the 2021 race at Barcelona, who won it?", 2021),
        ("Who won at Barcelona, since we didn't see the 2024 race?", 2024),
        ("Since it wasn't on TV in 2022, who won at Barcelona?", 2022),
        ("I was away. Since there was no TV in 2023, who won at Barcelona?", 2023),
        ("Since I missed last year's race at Barcelona, who won it?", 2025),
        ("Since I was away in 2021, who won at Barcelona?", 2021),
        ("Since I'm new tell me about the 2024 Barcelona race", 2024),
        ("Since you're good at this, who won at Barcelona in 2024?", 2024),
        ("I am lost since I am new to the 2024 Barcelona race", 2024),
        ("Since it all began tell me who won at Barcelona in 2024", 2024),
    ):
        linked = linker.link(_intent({"circuit_ref": "catalunya"}), question)
        assert linked["metadata_filter"]["season"] == season, question
    linked = linker.link(
        _intent({"circuit_ref": "catalunya"}),
        "Who has won the most at Barcelona since it hosted the 2018 race?",
    )
    assert linked["metadata_filter"] == {"circuit_ref": "catalunya"}


def test_a_year_far_from_since_or_past_a_full_stop_is_its_own() -> None:
    for question in (
        "I've been a fan since Alonso left. Who won at Barcelona in 2024?",
        "Since I only started watching a little while ago, who won at Barcelona in "
        "2024?",
        "I've watched since Covid, who won the 2024 race at Barcelona?",
        "I've watched since Covid and who won at Barcelona in 2024?",
    ):
        linked = _linker().link(_intent({"circuit_ref": "catalunya"}), question)
        assert linked["metadata_filter"]["season"] == 2024, question
    linker = _linker()
    linker.today = lambda: date(2026, 11, 20)
    for question in (
        "I haven't watched since June. Who won at Barcelona last year?",
        "I've watched since Covid, who won at Barcelona last year?",
    ):
        linked = linker.link(_intent({"circuit_ref": "catalunya"}), question)
        assert linked["metadata_filter"]["season"] == 2025, question


def test_a_year_before_the_knowledge_base_still_skips_the_filter() -> None:
    linker = EntityLinker.from_rows(
        [*KB, {"season": 2018, "circuit_ref": "suzuka"}], DRIVERS, TEAMS, CIRCUITS
    )
    out = linker.link(_intent(), "Who won at Suzuka in 1989?")
    assert out["metadata_filter"] == {}


def test_a_classifier_season_beats_the_year_in_the_question() -> None:
    out = _linker().link(
        _intent({"circuit_ref": "suzuka", "season": 2025}),
        "Who won at Suzuka in 2026?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "suzuka", "season": 2025}


def test_a_year_in_the_question_is_not_added_to_profile_filters() -> None:
    out = _linker().link(_intent(), "How many wins has Lando Norris taken in 2026?")
    assert out["metadata_filter"] == {"driver_ref": "norris"}


# The circuit's profile (#44): a season read from the question narrows the
# filter to that year's race, so the profile is named for a slot of its own


def test_a_season_read_from_the_question_names_the_circuit_profile() -> None:
    out = _linker().link(
        _intent({"circuit_ref": "suzuka"}),
        "Why is Suzuka hard on tyres for the 2026 cars?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "suzuka", "season": 2026}
    assert out["circuit_profile"] == "suzuka"


def test_a_classifier_season_names_no_circuit_profile() -> None:
    out = _linker().link(
        _intent({"circuit_ref": "suzuka", "season": 2026}),
        "Who won at Suzuka in 2026?",
    )
    assert out["circuit_profile"] is None


def test_no_season_or_no_circuit_names_no_circuit_profile() -> None:
    linker = _linker()
    two_years = linker.link(_intent(), "Who won at Suzuka in 2025 and in 2026?")
    no_circuit = linker.link(_intent(), "How many wins has Lando Norris taken in 2026?")
    assert two_years["circuit_profile"] is None
    assert no_circuit["circuit_profile"] is None


def _corner_linker(kb_circuits: tuple[str, ...] = ("monza", "spa", "monaco")):
    extra = [
        {
            "ref": "monza",
            "name": "Autodromo Nazionale di Monza",
            "location": "Monza",
            "country": "Italy",
        },
        {
            "ref": "spa",
            "name": "Circuit de Spa-Francorchamps",
            "location": "Spa",
            "country": "Belgium",
        },
        {
            "ref": "monaco",
            "name": "Circuit de Monaco",
            "location": "Monte-Carlo",
            "country": "Monaco",
        },
        {
            "ref": "silverstone",
            "name": "Silverstone Circuit",
            "location": "Silverstone",
            "country": "UK",
        },
    ]
    return EntityLinker.from_rows(
        [*KB, *({"circuit_ref": ref} for ref in kb_circuits)],
        DRIVERS,
        TEAMS,
        [*CIRCUITS, *extra],
    )


def test_a_famous_corner_names_its_circuit() -> None:
    # Before the corner names, a question naming only a corner got no circuit
    # filter, and vector search returned glossary chunks instead of the track
    linker = _corner_linker()
    cases = {
        "How fast is the Parabolica?": "monza",
        "Why is Eau Rouge so hard to take flat out?": "spa",
        "How slow is the Sainte Dévote corner?": "monaco",
        "Is 130R still flat out?": "suzuka",
    }
    for question, ref in cases.items():
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {"circuit_ref": ref}, question
        assert out["entities"]["circuits"] == [ref], question


def test_a_corner_the_classifier_names_is_repaired_to_its_circuit() -> None:
    out = _corner_linker().link(
        _intent({"circuit_ref": "parabolica"}), "Tell me about the Parabolica."
    )
    assert out["metadata_filter"] == {"circuit_ref": "monza"}


def test_corner_names_that_are_everyday_words_are_not_aliases() -> None:
    linker = _corner_linker(("monza", "spa", "monaco", "silverstone"))
    for question in (
        "Is Copse a fast corner?",
        "What happened at the Casino?",
        "Who was Alberto Ascari?",
        "Where is the Swimming Pool section?",
    ):
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {}, question


def test_a_corner_needs_its_circuit_in_the_knowledge_base() -> None:
    # No Spa doc: the corner must not invent a filter that matches nothing
    out = _corner_linker(("monza",)).link(_intent(), "What is Eau Rouge?")
    assert out["metadata_filter"] == {}


def test_a_corner_the_question_names_beats_the_classifiers_other_circuit() -> None:
    # Gold circ-09: the classifier filed the question under Monaco, so Spa's
    # page reached the top 5 only through its own slot
    intent = _intent({"circuit_ref": "monaco", "season": 2024})
    intent["entities"]["circuits"] = ["monaco"]
    out = _corner_linker().link(intent, "Was Blanchimont taken flat out in 2024?")
    assert out["metadata_filter"] == {"circuit_ref": "spa", "season": 2024}
    # Both circuits keep their searches and slots
    assert set(out["entities"]["circuits"]) == {"monaco", "spa"}


def test_the_classifiers_circuit_stays_when_the_question_names_it_too() -> None:
    linker = _corner_linker()
    # A weak alias (the country) still counts as naming it here
    out = linker.link(
        _intent({"circuit_ref": "monaco"}), "Is Monaco slower than Eau Rouge?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "monaco"}
    # Two circuits in the question: the classifier's choice stands
    out = linker.link(
        _intent({"circuit_ref": "monza"}), "Is Eau Rouge harder than the Rascasse?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "monza"}


def test_the_classifiers_circuit_stays_when_the_question_names_none() -> None:
    out = _corner_linker().link(
        _intent({"circuit_ref": "monaco"}), "Who won the race in the principality?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "monaco"}


def test_a_full_circuit_name_does_not_beat_the_classifiers_circuit() -> None:
    # "Japanese" names Suzuka, but no alias says so: only a corner, which the
    # classifier doesn't know, overrides its circuit
    out = _corner_linker().link(
        _intent({"circuit_ref": "suzuka"}), "Was the Japanese GP faster than Monza?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "suzuka"}


def test_a_corner_beside_a_race_name_does_not_beat_the_classifiers_circuit() -> None:
    # "the Japanese GP" names Suzuka with no alias to show it, so a corner
    # beside a race name is a comparison, not a misfiled corner
    linker = _corner_linker()
    for question in (
        "Was the Japanese GP faster than the Parabolica?",
        "Is the Parabolica harder than anything at the Japanese Grand Prix?",
    ):
        out = linker.link(_intent({"circuit_ref": "suzuka"}), question)
        assert out["metadata_filter"] == {"circuit_ref": "suzuka"}, question


# Years and seasons. The classifier doesn't know today's date: live
# on Dec 11, "What happened in Abu Dhabi last year?" and "How did Verstappen win
# the Abu Dhabi Grand Prix from fourth?" were both answered from the 2023 race.

TODAY = date(2026, 12, 11)
YEAR_KB = [
    *(
        {"category": "race", "season": y, "circuit_ref": "yas_marina"}
        for y in (2021, 2023, 2025, 2026)
    ),
    *({"category": "race", "season": y, "circuit_ref": "monaco"} for y in (2024, 2025)),
    {"category": "circuits", "circuit_ref": "monaco"},
    # A circuit profile with no race doc
    {"category": "circuits", "circuit_ref": "suzuka"},
    {"category": "season", "season": 2026},
    {
        "category": "driver",
        "driver_ref": "max_verstappen",
        "constructor_ref": "red_bull",
    },
    {"category": "driver", "driver_ref": "antonelli", "constructor_ref": "mercedes"},
    {"category": "team", "constructor_ref": "mercedes"},
]
YEAR_DRIVERS = [
    {"ref": "max_verstappen", "forename": "Max", "surname": "Verstappen"},
    {"ref": "antonelli", "forename": "Andrea Kimi", "surname": "Antonelli"},
]
YEAR_TEAMS = [
    {"ref": "red_bull", "name": "Red Bull"},
    {"ref": "mercedes", "name": "Mercedes"},
]
YEAR_CIRCUITS = [
    {
        "ref": "yas_marina",
        "name": "Yas Marina Circuit",
        "location": "Abu Dhabi",
        "country": "UAE",
    },
    {
        "ref": "monaco",
        "name": "Circuit de Monaco",
        "location": "Monte-Carlo",
        "country": "Monaco",
    },
    {
        "ref": "suzuka",
        "name": "Suzuka Circuit",
        "location": "Suzuka",
        "country": "Japan",
    },
]


def _year_linker(
    today: date = TODAY, kb: Sequence[dict] = tuple(YEAR_KB)
) -> EntityLinker:
    linker = EntityLinker.from_rows(kb, YEAR_DRIVERS, YEAR_TEAMS, YEAR_CIRCUITS)
    linker.today = lambda: today
    return linker


def test_a_race_named_without_a_year_is_the_latest_one_run() -> None:
    linker = _year_linker()
    for question in (
        "How did Verstappen win the Abu Dhabi Grand Prix from fourth?",
        "Who won the Abu Dhabi GP?",
        "Who won the last Abu Dhabi Grand Prix?",
    ):
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {
            "circuit_ref": "yas_marina",
            "season": 2026,
        }, question
        assert out["latest_race"] is True, question
    out = linker.link(
        _intent(), "How did Verstappen win the Abu Dhabi Grand Prix from fourth?"
    )
    assert out["entities"]["drivers"] == ["max_verstappen"]


def test_the_latest_race_is_the_newest_season_with_a_race_doc_there() -> None:
    out = _year_linker().link(_intent(), "Who won the Monaco Grand Prix?")
    assert out["metadata_filter"] == {"circuit_ref": "monaco", "season": 2025}
    # The season narrowed the filter to one race: the profile keeps a slot (#44)
    assert out["circuit_profile"] == "monaco"


def test_the_latest_race_beats_a_season_the_classifier_guessed() -> None:
    # No year in the question, so the classifier's season is a guess
    out = _year_linker().link(
        _intent({"circuit_ref": "yas_marina", "season": 2023}),
        "Who won the Abu Dhabi Grand Prix?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2026}


def test_the_latest_race_beats_a_guessed_season_older_than_the_docs() -> None:
    # A 2017 guess would otherwise drop the circuit as a history question
    linker = _year_linker()
    assert linker.first_season > 2017
    out = linker.link(
        _intent({"circuit_ref": "yas_marina", "season": 2017}),
        "Who won the Abu Dhabi Grand Prix?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2026}
    assert out["latest_race"] is True


def test_a_year_in_the_question_beats_the_latest_race() -> None:
    out = _year_linker().link(_intent(), "Who won the 2023 Abu Dhabi Grand Prix?")
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2023}
    assert out["latest_race"] is False


def test_history_questions_keep_every_season() -> None:
    linker = _year_linker()
    for question in (
        "Who has won the Abu Dhabi Grand Prix the most?",
        "Has anyone ever won the Monaco GP from tenth?",
        "What is the history of the Monaco Grand Prix?",
        "What is the lap record at the Abu Dhabi Grand Prix?",
        "How many times has Verstappen won the Abu Dhabi GP?",
        "Who won the first Abu Dhabi Grand Prix?",
        "Who won the inaugural Abu Dhabi GP?",
        "When was the last time a Ferrari won the Monaco Grand Prix?",
        "Who is the all-time best at the Monaco Grand Prix?",
        "List every Abu Dhabi Grand Prix winner.",
        "Who won the Monaco GP every year?",
        "Who were the winners of the Abu Dhabi GP?",
        "Who were the last five winners of the Monaco GP?",
        "Who won the last 3 Abu Dhabi GP races?",
        "How has Verstappen done at the Abu Dhabi GP over the years?",
        "Who won the Monaco Grand Prix in the past?",
        "Who won the past few Abu Dhabi GP races?",
        "What happened in previous years at the Monaco GP?",
    ):
        out = linker.link(_intent(), question)
        assert "season" not in out["metadata_filter"], question
        assert out["latest_race"] is False, question


def test_how_a_race_usually_goes_is_every_running_of_it() -> None:
    linker = _year_linker()
    for question in (
        "How often does the pole-sitter win the Monaco Grand Prix?",
        "How often is there a safety car at the Monaco GP?",
        "Does starting first win the Monaco Grand Prix?",
        "Does pole position matter at the Monaco GP?",
        "Who usually wins the Monaco Grand Prix?",
        "How many stops do winners normally make at the Monaco GP?",
        "Is it hard to overtake at the Monaco Grand Prix?",
        "How hard is it to pass at the Monaco GP?",
        "Can you overtake at the Monaco Grand Prix?",
        "Is overtaking possible at the Monaco GP?",
        "Do you need pole to win the Monaco Grand Prix?",
        "How hard is overtaking at the Monaco GP?",
        "Is overtaking at the Monaco Grand Prix hard?",
        "What does it take to win the Monaco Grand Prix?",
        "Do the leaders tend to stop once at the Monaco GP?",
        "How do you win the Monaco Grand Prix?",
        "Do we need rain to win the Monaco GP?",
        "Does the driver on pole win the Monaco GP?",
        "Do you really need pole to win the Monaco GP?",
        "Does a driver's starting position help win the Monaco GP?",
        "Does pole position decide the win at the Monaco GP?",
        "Does pole win the Monaco GP? What do the numbers say?",
    ):
        # A season the classifier gave is a guess: the question has no year in it
        for guess in ({}, {"season": 2024}):
            out = linker.link(_intent({"circuit_ref": "monaco"} | guess), question)
            assert out["latest_race"] is False, question
            assert out["metadata_filter"] == {"circuit_ref": "monaco"}, question


def test_what_one_race_did_is_still_the_latest() -> None:
    linker = _year_linker()
    for question in (
        "How hard was it to pass at the Monaco GP?",
        "How often did Norris stop at the Monaco GP?",
        "Did pole position matter at the Monaco GP?",
        "Why did Leclerc not win the Monaco Grand Prix?",
        "What did Norris do to win the Monaco Grand Prix?",
        "Do you think Norris deserved to win the Monaco Grand Prix?",
        "How do you explain Norris's win at the Monaco Grand Prix?",
        "How do you rate the McLaren win at the Monaco GP?",
        "What do you make of his win at the Monaco GP?",
        "What does Norris's win at the Monaco GP mean for the championship?",
        "What does the McLaren win at the Monaco GP mean?",
        "How does the McLaren win at the Monaco GP change the title race?",
        "Does the McLaren win at the Monaco GP mean Norris is champion?",
        "Does Norris's Monaco GP win matter for the title?",
        "Does Norris's dominant Monaco Grand Prix win matter for the title?",
    ):
        out = linker.link(_intent(), question)
        assert out["latest_race"] is True, question
        assert out["metadata_filter"] == {"circuit_ref": "monaco", "season": 2025}


def test_one_races_laps_and_overtakes_are_not_history() -> None:
    linker = _year_linker()
    for question in (
        "Did Verstappen lead every lap of the Abu Dhabi Grand Prix?",
        "How did Verstappen get past Piastri in the Abu Dhabi GP?",
        "Who was the winner of the Abu Dhabi GP?",
        "Who was on pole for the Abu Dhabi GP?",
        "What happened in the last few laps of the Abu Dhabi GP?",
        "Who led the last 10 laps of the Abu Dhabi Grand Prix?",
        "How did Norris get past two cars at the Abu Dhabi GP?",
        "Did Verstappen lead every single lap of the Abu Dhabi Grand Prix?",
        "Is every corner at the Abu Dhabi GP flat out?",
    ):
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {
            "circuit_ref": "yas_marina",
            "season": 2026,
        }, question
        assert out["latest_race"] is True, question


def test_one_races_laps_stay_its_latest_running_whatever_its_name() -> None:
    # A one-word race name or "the race" must not reach a history word
    linker = _year_linker()
    for question, circuit, season in (
        ("Did Verstappen lead every lap of the Monaco Grand Prix?", "monaco", 2025),
        ("Who led every lap of the Monaco GP?", "monaco", 2025),
        ("Did he lead every lap of the race at the Abu Dhabi GP?", "yas_marina", 2026),
        ("What happened in the last few laps of the Monaco GP?", "monaco", 2025),
    ):
        out = linker.link(_intent({"circuit_ref": circuit, "season": 2023}), question)
        assert out["metadata_filter"] == {
            "circuit_ref": circuit,
            "season": season,
        }, question
        assert out["latest_race"] is True, question


def test_a_count_before_a_singular_race_name_is_history() -> None:
    linker = _year_linker()
    for question in (
        "Who won the last three Monaco Grand Prix?",
        "Who won the last 3 Abu Dhabi GP?",
    ):
        out = linker.link(_intent(), question)
        assert "season" not in out["metadata_filter"], question
        assert out["latest_race"] is False, question


def test_a_race_still_to_come_is_not_the_latest_one_run() -> None:
    # In race week the latest Abu Dhabi race stored is last year's: the
    # question means the next one, which the race calendar covers
    linker = _year_linker()
    for question in (
        "When does the Abu Dhabi Grand Prix start?",
        "When's the Abu Dhabi GP?",
        "What time is the Abu Dhabi GP?",
        "Who will win the Abu Dhabi Grand Prix?",
        "Who is going to win the Abu Dhabi GP?",
        "Who's on pole for the Abu Dhabi Grand Prix?",
        "Who is on pole for the Abu Dhabi GP?",
        "Will it rain at the Abu Dhabi GP this weekend?",
        "Is the Abu Dhabi GP tomorrow?",
        "The Abu Dhabi GP starts at what time?",
        "When is the next Abu Dhabi Grand Prix?",
        "Is there an upcoming Abu Dhabi GP?",
    ):
        out = linker.link(_intent(), question)
        assert out["latest_race"] is False, question
        assert out["metadata_filter"] == {"circuit_ref": "yas_marina"}, question
    # A season the classifier gave is a guess, and the race isn't stored yet:
    # the circuit's races and the race calendar answer it
    out = linker.link(
        _intent({"circuit_ref": "yas_marina", "season": 2023}),
        "Who's on pole for the Abu Dhabi Grand Prix?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina"}
    assert out["latest_race"] is False
    # A year in the question still counts
    out = linker.link(_intent(), "When does the 2027 Abu Dhabi Grand Prix start?")
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2027}


def test_lap_times_are_one_races_not_history() -> None:
    out = _year_linker().link(
        _intent(), "What were the lap times at the Abu Dhabi Grand Prix?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2026}


def test_the_first_lap_of_a_race_is_not_its_first_running() -> None:
    out = _year_linker().link(
        _intent(), "Who led the first lap of the Abu Dhabi Grand Prix?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2026}


def test_a_race_needs_grand_prix_or_gp_in_the_singular() -> None:
    linker = _year_linker()
    for question in (
        "What happened in Abu Dhabi?",
        "Which Grands Prix has Verstappen won in Abu Dhabi?",
    ):
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {"circuit_ref": "yas_marina"}, question
        assert out["latest_race"] is False, question


def test_a_second_circuit_means_no_latest_race() -> None:
    out = _year_linker().link(
        _intent({"circuit_ref": "monaco"}),
        "Is the Monaco Grand Prix slower than Abu Dhabi?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "monaco"}


def test_a_circuit_without_race_docs_gets_no_season() -> None:
    out = _year_linker().link(
        _intent({"circuit_ref": "suzuka"}), "Who won the Japanese GP?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "suzuka"}
    assert out["latest_race"] is False


def test_last_year_and_this_season_come_from_the_calendar() -> None:
    linker = _year_linker()
    cases = {
        "What happened in Abu Dhabi last year?": 2025,
        "Who won in Abu Dhabi last season?": 2025,
        "How did this year's race in Abu Dhabi go?": 2026,
        "Who was on the podium in Abu Dhabi this season?": 2026,
    }
    for question, season in cases.items():
        out = linker.link(_intent(), question)
        assert out["metadata_filter"] == {
            "circuit_ref": "yas_marina",
            "season": season,
        }, question
        assert out["latest_race"] is False, question


def test_the_clock_decides_what_last_year_means() -> None:
    out = _year_linker(today=date(2027, 3, 1)).link(
        _intent(), "What happened in Abu Dhabi last year?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2026}


def test_this_season_is_the_newest_run_until_the_new_year_has_a_race() -> None:
    title = "Who won the title this season?"
    race = "Who was on the podium in Abu Dhabi this year?"
    january = _year_linker(today=date(2027, 1, 5))
    assert january.link(_intent(), title)["season_page"] == 2026
    assert january.link(_intent(), race)["metadata_filter"] == {
        "circuit_ref": "yas_marina",
        "season": 2026,
    }
    # "Last season" is the same one all winter
    assert january.link(_intent(), "Who won the title last season?")["season_page"] == (
        2026
    )
    # The new season's first race moves it on
    opener = {"category": "race", "season": 2027, "circuit_ref": "monaco"}
    april = _year_linker(today=date(2027, 4, 5), kb=[*YEAR_KB, opener])
    assert april.link(_intent(), race)["metadata_filter"] == {
        "circuit_ref": "yas_marina",
        "season": 2027,
    }


JANUARY = date(2027, 1, 5)


@pytest.mark.parametrize(
    "question",
    [
        "When does Abu Dhabi race this season?",
        "When do they race in Abu Dhabi this season?",
        "When are the Abu Dhabi sessions this year?",
        "What time are the Abu Dhabi sessions this year?",
        "Do you know when the Abu Dhabi race starts this season?",
        "What date is the Abu Dhabi GP this year?",
        "What's the date of the Abu Dhabi GP this year?",
        "What\u2019s the date of the Abu Dhabi GP this year?",
        "Which day does Abu Dhabi race this season?",
        "Will Verstappen win in Abu Dhabi this season?",
        "Who'll win in Abu Dhabi this season?",
        "Why won't Verstappen race in Abu Dhabi this season?",
        "Who is going to win in Abu Dhabi this year?",
    ],
)
def test_a_race_still_to_come_this_season_keeps_the_calendars_year(
    question: str,
) -> None:
    out = _year_linker(today=JANUARY).link(_intent(), question)
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2027}


@pytest.mark.parametrize(
    "question",
    [
        "What day was the Abu Dhabi GP this year?",
        "Which date did Abu Dhabi race on this season?",
        "When did Verstappen win in Abu Dhabi this season?",
        "What time did the Abu Dhabi race start this year?",
        # "Starts" and "the next" tell of races already run here
        "How many starts did Verstappen make in Abu Dhabi this season?",
        "How many starts has Verstappen made in Abu Dhabi this season?",
        "Who won the next race after Abu Dhabi this season?",
        "Who has the next best lap in Abu Dhabi this season?",
        "Who was fastest in Abu Dhabi this season, and who won?",
    ],
)
def test_a_race_already_run_this_season_is_the_season_just_over(question: str) -> None:
    out = _year_linker(today=JANUARY).link(_intent(), question)
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2026}


def test_next_season_beside_this_one_leaves_this_one_the_season_just_over() -> None:
    question = "Who won the title this season, and who's the favourite next season?"
    out = _year_linker(today=JANUARY).link(_intent(), question)
    assert out["season_page"] == 2026


def test_a_phones_curly_apostrophe_reads_as_a_typed_one() -> None:
    for question in (
        "When's the Abu Dhabi GP?",
        "Who's on pole for the Abu Dhabi GP?",
        "What's the date of the Abu Dhabi GP?",
        "Who won this year's title?",
    ):
        typed = _year_linker().link(_intent(), question)
        phone = _year_linker().link(_intent(), question.replace("'", "\u2019"))
        assert phone == typed, question


def test_the_date_of_a_race_without_a_year_is_the_latest_ones() -> None:
    # The race doc of the latest one run holds its date
    for question in (
        "What date is the Abu Dhabi GP?",
        "What's the date of the Abu Dhabi GP?",
        "Which day is the Abu Dhabi Grand Prix?",
    ):
        out = _year_linker().link(_intent(), question)
        assert out["metadata_filter"] == {
            "circuit_ref": "yas_marina",
            "season": 2026,
        }, question
        assert out["latest_race"] is True, question


@pytest.mark.parametrize("today", [TODAY, JANUARY])
@pytest.mark.parametrize("guess", [{}, {"season": 2026}, {"season": 2023}])
@pytest.mark.parametrize(
    "question",
    [
        "Was Abu Dhabi better this year than last year?",
        "Was Abu Dhabi better this year than last year (2025)?",
        "Was Abu Dhabi better this year than last year or in 2021?",
    ],
)
def test_this_year_and_last_year_together_stay_two_seasons(
    question: str, guess: dict, today: date
) -> None:
    # A season the classifier gave would hide one side of the comparison
    out = _year_linker(today=today).link(
        _intent({"circuit_ref": "yas_marina", **guess}), question
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina"}


def test_this_year_beside_another_last_is_one_season() -> None:
    for question in (
        "How did Verstappen do in Abu Dhabi this year and last weekend?",
        "Who led in Abu Dhabi this season on the last lap?",
        "Did Verstappen start higher in Abu Dhabi this season than last round?",
        "Who was in front in Abu Dhabi this year with last place a lap down?",
        # "Last" as a place, or as to endure
        "In this year's Abu Dhabi GP, who finished first and last?",
        "At this year's Abu Dhabi GP, who finished second to last?",
        "Which driver this season went from first to last in Abu Dhabi?",
        "This season, how long did the hards have to last in Abu Dhabi?",
    ):
        out = _year_linker().link(_intent(), question)
        assert out["metadata_filter"] == {
            "circuit_ref": "yas_marina",
            "season": 2026,
        }, question


def test_who_finished_last_keeps_the_seasons_page() -> None:
    question = "In this season's championship, who finished first and last?"
    assert _year_linker().link(_intent(), question)["season_page"] == 2026


def test_last_year_beats_a_season_the_classifier_guessed() -> None:
    out = _year_linker().link(
        _intent({"circuit_ref": "yas_marina", "season": 2023}),
        "What happened in Abu Dhabi last year?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2025}


def test_a_guessed_season_older_than_the_docs_doesnt_drop_last_years_circuit() -> None:
    linker = _year_linker()
    assert linker.first_season > 2017
    out = linker.link(
        _intent({"circuit_ref": "yas_marina", "season": 2017}),
        "What happened in Abu Dhabi last year?",
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina", "season": 2025}
    # With no year in the question, the classifier's old season still means
    # a history question the race docs can't answer
    out = linker.link(
        _intent({"circuit_ref": "yas_marina", "season": 2017}),
        "What happened in Abu Dhabi back then?",
    )
    assert out["metadata_filter"] == {}


def test_last_year_and_another_year_leave_the_season_out() -> None:
    out = _year_linker().link(
        _intent(), "Was Abu Dhabi more exciting this year than in 2021?"
    )
    assert out["metadata_filter"] == {"circuit_ref": "yas_marina"}


def test_this_season_adds_nothing_to_a_drivers_filter() -> None:
    out = _year_linker().link(
        _intent(), "How many points has Antonelli scored this season?"
    )
    assert out["metadata_filter"] == {"driver_ref": "antonelli"}


def test_the_clock_is_todays_utc_date_by_default() -> None:
    linker = EntityLinker.from_rows(YEAR_KB, YEAR_DRIVERS, YEAR_TEAMS, YEAR_CIRCUITS)
    before = datetime.now(UTC).date()
    today = linker.today()
    assert today in {before, datetime.now(UTC).date()}


# A season's page (knowledge/seasons/): a question about a title, a
# championship, a champion or the standings gets it a slot


def test_a_title_question_names_its_seasons_page() -> None:
    out = _year_linker().link(
        _intent({"driver_ref": "antonelli"}, ["antonelli"]),
        "How did Antonelli win the 2026 title?",
    )
    assert out["season_page"] == 2026
    assert out["metadata_filter"] == {"driver_ref": "antonelli"}


def test_with_no_year_the_newest_seasons_page() -> None:
    linker = _year_linker(kb=[*YEAR_KB, {"category": "season", "season": 2025}])
    for question in (
        "Who won the drivers' championship?",
        "Who leads the standings?",
        "How did Antonelli become champion?",
        "Who won the teams' title this year?",
    ):
        assert linker.link(_intent(), question)["season_page"] == 2026, question


def test_a_title_question_about_nobody_and_no_year_is_the_newest_seasons() -> None:
    # The classifier doesn't know the date, so its season for these is a guess
    linker = _year_linker(kb=[*YEAR_KB, {"category": "season", "season": 2023}])
    for question in (
        "Who won the championship?",
        "Who is the champion?",
        "Which team won the constructors' title?",
    ):
        out = linker.link(_intent({"season": 2023}), question)
        assert out["season_page"] == 2026, question
    # Told by something that happened in it, the season isn't a guess
    out = linker.link(
        _intent({"season": 2023}), "Who won the title the year Las Vegas came back?"
    )
    assert out["season_page"] == 2023


def test_the_classifiers_season_names_its_page() -> None:
    linker = _year_linker(kb=[*YEAR_KB, {"category": "season", "season": 2025}])
    by_filter = linker.link(
        _intent({"season": 2025}), "Who won the title the year Verstappen lost it?"
    )
    named = _intent()
    named["entities"]["seasons"] = [2025]
    by_entities = linker.link(named, "Who won the title the year Verstappen lost it?")
    assert by_filter["season_page"] == 2025
    assert by_entities["season_page"] == 2025


def test_a_classifier_season_with_no_page_names_none() -> None:
    # The 2026 page is about Antonelli, not Hamilton's first title
    linker = _year_linker()
    by_filter = linker.link(
        _intent({"season": 2008}), "How did Hamilton win his first title?"
    )
    named = _intent()
    named["entities"]["seasons"] = [2008]
    by_entities = linker.link(named, "How did Hamilton win his first title?")
    assert by_filter["season_page"] is None
    assert by_entities["season_page"] is None
    # No season from the classifier still means the newest page
    assert linker.link(_intent(), "Who won the title?")["season_page"] == 2026


def test_a_latest_race_names_its_own_seasons_page() -> None:
    # The classifier's 2023 is a guess: the linker took the race to be 2026's
    out = _year_linker().link(
        _intent({"circuit_ref": "yas_marina", "season": 2023}),
        "Who clinched the title at the Abu Dhabi GP?",
    )
    assert out["latest_race"] is True
    assert out["season_page"] == 2026


def test_a_year_with_no_page_names_none() -> None:
    linker = _year_linker()
    for question in (
        "How did Lewis Hamilton win his first title in 2008?",
        "Who won the title last year?",
    ):
        assert linker.link(_intent(), question)["season_page"] is None, question


def test_questions_without_title_words_name_no_seasons_page() -> None:
    linker = _year_linker()
    for question in ("Who won the Abu Dhabi Grand Prix?", "Tell me about Verstappen."):
        assert linker.link(_intent(), question)["season_page"] is None, question


def test_no_seasons_page_in_the_knowledge_base_names_none() -> None:
    assert _linker().link(_intent(), "Who won the title?")["season_page"] is None


def test_a_season_that_is_a_guess_names_the_circuits_records() -> None:
    linker = _year_linker()
    linker.today = lambda: date(2026, 11, 20)
    for question, guess, records in (
        # The latest race, the classifier's own guess, and a year beside "since"
        ("Who won the Monaco Grand Prix?", {}, "monaco"),
        ("Is qualifying everything in Monaco?", {"season": 2023}, "monaco"),
        ("Was 2025 in Monaco the closest since 2018?", {"season": 2025}, "monaco"),
        # The question's own year, and no season at all
        ("Who won the 2025 Monaco Grand Prix?", {}, None),
        ("Who won the Monaco Grand Prix last year?", {}, None),
        ("Who has won in Monaco since 2018?", {}, None),
    ):
        out = linker.link(_intent({"circuit_ref": "monaco"} | guess), question)
        assert out["circuit_records"] == records, question


def test_a_title_year_beside_since_still_gets_its_page() -> None:
    # The classifier puts a title's year in its list of seasons, not in the filter
    linker = _year_linker()
    linker.season_pages = {2021, 2025, 2026}
    picked = _intent()
    picked["entities"]["seasons"] = [2021]
    for question in (
        "Who won the title in 2021, Red Bull's first since 2013?",
        "Was the 2021 championship the closest since 2016?",
    ):
        assert linker.link(picked, question)["season_page"] == 2021, question
    picked["entities"]["seasons"] = [2021, 2013]
    both = linker.link(picked, "Who won the title in 2021, their first since 2013?")
    assert both["season_page"] == 2021
    last = linker.link(
        _intent(), "Who won the title last year, McLaren's first since 2008?"
    )
    assert last["season_page"] == 2025
    stopped = linker.link(
        _intent(),
        "I've followed F1 since 2018 and stopped in 2021. Who won the title last year?",
    )
    assert stopped["season_page"] == 2025
    for question, season in (
        ("Did Red Bull finish without a title last year, a first since 2020?", 2025),
        (
            "Was the title won before the last race this season, a first since 2023?",
            2026,
        ),
        ("Who has won the title since 2018, up to last year?", 2025),
    ):
        assert linker.link(_intent(), question)["season_page"] == season, question
    every = linker.link(_intent(), "Who has won the title since 2018?")
    assert every["season_page"] is None
