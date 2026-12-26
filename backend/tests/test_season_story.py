"""The season page: how a season's titles were won, from the standings stored
after every round (app/ingestion/season_story.py).

The 2026 rows are real, recorded from Jolpica on Dec 12, 2026 (tests/data/
season_2026.json): every round's top five drivers and top three teams (all of
them after round 23), and each Grand Prix's podium and pole-sitter rows.
"""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path

import pytest

from app.ingestion import generate_knowledge
from app.ingestion.season_story import (
    Entry,
    Finish,
    SeasonData,
    decided_round,
    led_from,
    season_page,
)
from app.rag.chunker import chunk_markdown
from app.schedule import RoundSchedule, load_schedule
from tests.fake_supabase import FakeSupabase

PAGE = "2026-season.md"
DATA = Path(__file__).resolve().parent / "data" / "season_2026.json"


def _season_2026(through: int | None = None) -> SeasonData:
    raw = json.loads(DATA.read_text(encoding="utf-8"))
    people, teams = raw["drivers"], raw["teams"]

    def table(rows: dict, names: dict) -> dict[int, list[Entry]]:
        return {
            int(rnd): [Entry(ref, names[ref], pos, pts) for ref, pos, pts in entries]
            for rnd, entries in rows.items()
            if through is None or int(rnd) <= through
        }

    return SeasonData(
        season=2026,
        schedule=load_schedule(2026),
        race_names={int(r): name for r, name in raw["races"].items()},
        drivers=table(raw["driver_standings"], people),
        teams=table(raw["team_standings"], teams),
        finishes=[
            Finish(rnd, ref, people[ref], teams[team], grid, pos)
            for rnd, ref, team, grid, pos in raw["results"]
            if through is None or rnd <= through
        ],
    )


@pytest.fixture(scope="module")
def page_2026() -> str:
    page = season_page(_season_2026())
    assert page is not None
    return page


def test_the_page_tells_how_the_champion_won(page_2026: str) -> None:
    assert (
        "Andrea Kimi Antonelli (Mercedes) won the 2026 drivers' championship with "
        "442 points, 101 more than Max Verstappen (Red Bull), second with 341"
    ) in page_2026
    assert (
        "Antonelli won 10 of the 23 Grands Prix, finished on the podium 18 times "
        "and started from pole 7 times."
    ) in page_2026


def test_the_page_says_who_led_before_him_and_from_when(page_2026: str) -> None:
    assert "George Russell led after rounds 1 and 2." in page_2026
    assert (
        "Antonelli took the lead after round 3, the Japanese Grand Prix, and led "
        "after every round from then to the end of the season."
    ) in page_2026


def test_the_page_says_where_the_title_was_decided(page_2026: str) -> None:
    assert (
        "The title was decided at round 19, the Mexico City Grand Prix: after it "
        "Andrea Kimi Antonelli was 119 points ahead of Max Verstappen with 4 races "
        "left, worth 100 points at most, so nobody could catch up."
    ) in page_2026
    # No race after round 12 had a sprint, so 4 races are 4 x 25 points
    assert "His biggest lead was 123 points, after round 18." in page_2026


def test_the_page_tells_the_teams_title_and_every_winner(page_2026: str) -> None:
    assert (
        "Mercedes won the 2026 teams' championship with 736 points, 191 more than "
        "Ferrari, second with 545."
    ) in page_2026
    assert (
        "- Round 13, Italian Grand Prix: Andrea Kimi Antonelli (Mercedes) "
        "from P19 on the grid"
    ) in page_2026
    assert (
        "The win from furthest back: Andrea Kimi Antonelli won the Italian Grand "
        "Prix (round 13) from P19 on the grid."
    ) in page_2026
    assert "Grand Prix wins in 2026: Andrea Kimi Antonelli 10, " in page_2026


def test_the_page_never_calls_a_race_the_finale_but_the_last_round(
    page_2026: str,
) -> None:
    # The model called round 13 the season's finale when no page said otherwise
    assert "**Rounds:** 23 of 23" in page_2026
    assert "- Round 23, Abu Dhabi Grand Prix: Andrea Kimi Antonelli, 442 points" in (
        page_2026
    )
    assert "finale" not in page_2026


def test_the_frontmatter_files_it_as_the_seasons_page(page_2026: str) -> None:
    head = page_2026.split("---\n")[1]
    assert "category: season\nseason: 2026\n" in head
    assert "  - antonelli\n  - max_verstappen\n  - russell\n" in head


def test_its_first_piece_answers_who_won_who_came_third_and_which_team(
    page_2026: str, tmp_path: Path
) -> None:
    # A title question is given one piece of the page. With the teams' title in a
    # piece of its own, "Who won the title in 2021?" was answered with Mercedes and
    # "Who came third in 2023?" not at all (asked Dec 25, 2026)
    folder = tmp_path / "seasons"
    folder.mkdir()
    (folder / "2026-season.md").write_text(page_2026, encoding="utf-8")
    first, second, *rest = (c["content"] for c in chunk_markdown(folder / PAGE))
    for said in (
        "**Drivers' champion:** Andrea Kimi Antonelli (Mercedes), 442 points",
        "**Teams' champion:** Mercedes, 736 points",
        "3. George Russell 294",
        "The teams' title was decided at round 20",
    ):
        assert said in first
    assert second.startswith("## How Antonelli won the 2026 drivers' title")
    assert not any("teams' title" in piece for piece in (second, *rest))


def test_a_season_still_running_says_who_leads_and_what_is_left() -> None:
    page = season_page(_season_2026(through=10))
    assert page is not None
    assert "After round 10 of 23, Andrea Kimi Antonelli (Mercedes) leads" in page
    assert "has led after every round since." in page
    assert "The title isn't decided yet: 13 rounds left" in page
    assert "won the 2026 drivers' championship" not in page


def test_a_round_without_standings_means_no_page() -> None:
    whole = _season_2026()
    drivers = {r: rows for r, rows in whole.drivers.items() if r != 5}
    gap = SeasonData(
        whole.season, whole.schedule, whole.race_names, drivers, whole.teams, []
    )
    assert season_page(gap) is None


def test_a_round_without_its_grand_prix_result_means_no_page() -> None:
    # Standings for every round, but round 5's results never stored: the win,
    # podium and pole counts would leave it out without saying so
    whole = _season_2026()
    partial = replace(whole, finishes=[f for f in whole.finishes if f.round != 5])
    assert season_page(partial) is None


def test_no_schedule_file_means_no_page() -> None:
    whole = _season_2026()
    bare = SeasonData(
        whole.season, [], whole.race_names, whole.drivers, whole.teams, []
    )
    assert season_page(bare) is None


def _two_round_schedule(sprint_in_round_2: bool) -> list[RoundSchedule]:
    one, two = load_schedule(2026)[:2]
    return [one, replace(two, round=2, sprint=sprint_in_round_2)]


def test_a_sprint_still_to_run_counts_in_the_points_left() -> None:
    # 26 ahead with one race left (25) is decided; with its sprint too (33) it isn't
    after_one = {1: [Entry("a", "A", 1, 26.0), Entry("b", "B", 2, 0.0)]}
    assert decided_round("driver", after_one, _two_round_schedule(False), 2026) == 1
    assert decided_round("driver", after_one, _two_round_schedule(True), 2026) is None
    # In 2023 the last race was worth 26 with its fastest lap, in 2021 a sprint 3
    assert decided_round("driver", after_one, _two_round_schedule(False), 2023) is None


def _sprint_finale(
    round_2: tuple[float, float], wins: tuple[int, int] | None, gp_2_stored: bool
) -> SeasonData:
    """Two rounds, a sprint in the last; A won round 1's Grand Prix. ``round_2``
    is the points stored after round 2, ``wins`` A's and B's wins in them."""

    def entry(ref: str, pos: int, pts: float, won: int | None) -> Entry:
        return Entry(ref, ref.upper(), pos, pts, won)

    a_wins, b_wins = wins if wins is not None else (None, None)
    finishes = [Finish(1, "a", "A", "Team", 1, 1)]
    if gp_2_stored:
        finishes.append(Finish(2, "a", "A", "Team", 1, 1))
    return SeasonData(
        season=2026,
        schedule=_two_round_schedule(True),
        race_names={1: "Australian Grand Prix", 2: "Chinese Grand Prix"},
        drivers={
            1: [
                entry("a", 1, 25.0, None if wins is None else 1),
                entry("b", 2, 18.0, None if wins is None else 0),
            ],
            2: [entry("a", 1, round_2[0], a_wins), entry("b", 2, round_2[1], b_wins)],
        },
        teams={},
        finishes=finishes,
    )


@pytest.mark.parametrize(
    ("wins", "gp_2_stored"),
    [(None, False), ((1, 0), False), ((1, 0), True)],
    ids=["no-result", "no-result-wins-read", "result-in-standings-not"],
)
def test_a_last_round_stored_after_its_sprint_only_is_left_out(
    wins: tuple[int, int] | None, gp_2_stored: bool
) -> None:
    # After round 2's sprint A leads by 8 with its Grand Prix (25) still to run
    page = season_page(_sprint_finale((33.0, 25.0), wins, gp_2_stored))
    assert page is not None
    assert "won the 2026 drivers' championship" not in page
    assert "isn't decided yet" in page
    assert "## After round 1: 2026 standings" in page
    assert "Chinese Grand Prix" not in page


@pytest.mark.parametrize("wins", [None, (2, 0)], ids=["wins-not-read", "wins-add-up"])
def test_a_last_round_with_its_grand_prix_in_ends_the_season(
    wins: tuple[int, int] | None,
) -> None:
    page = season_page(_sprint_finale((58.0, 43.0), wins, gp_2_stored=True))
    assert page is not None
    assert "A (Team) won the 2026 drivers' championship" in page
    assert "## Final 2026 standings" in page


def test_led_from_finds_the_last_change_of_leader() -> None:
    rounds = {
        1: [Entry("a", "A", 1, 25.0), Entry("b", "B", 2, 18.0)],
        2: [Entry("b", "B", 1, 43.0), Entry("a", "A", 2, 40.0)],
        3: [Entry("a", "A", 1, 65.0), Entry("b", "B", 2, 61.0)],
    }
    assert led_from(rounds, "a") == 3
    assert led_from(rounds, "b") is None


def test_the_generator_reads_the_database_and_writes_the_page(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setattr(generate_knowledge, "KNOWLEDGE_DIR", tmp_path)
    schedule = _two_round_schedule(False)
    db = FakeSupabase(
        {
            "races": [
                {
                    "id": 10,
                    "season": 2026,
                    "round": 1,
                    "name": "Australian Grand Prix",
                    "date": "2026-03-08",
                    "time": None,
                    "circuits": {"name": "x", "ref": "albert_park"},
                },
                {
                    "id": 11,
                    "season": 2026,
                    "round": 2,
                    "name": "Chinese Grand Prix",
                    "date": "2026-03-15",
                    "time": None,
                    "circuits": {"name": "y", "ref": "shanghai"},
                },
            ],
            "standings": [
                {
                    "id": 1,
                    "entity_id": 1,
                    "type": "driver",
                    "season": 2026,
                    "round": 1,
                    "position": 1,
                    "points": 25,
                },
                {
                    "id": 2,
                    "entity_id": 2,
                    "type": "driver",
                    "season": 2026,
                    "round": 1,
                    "position": 2,
                    "points": 18,
                },
                {
                    "id": 3,
                    "entity_id": 2,
                    "type": "driver",
                    "season": 2026,
                    "round": 2,
                    "position": 1,
                    "points": 43,
                },
                {
                    "id": 4,
                    "entity_id": 1,
                    "type": "driver",
                    "season": 2026,
                    "round": 2,
                    "position": 2,
                    "points": 33,
                },
                {
                    "id": 5,
                    "entity_id": 7,
                    "type": "constructor",
                    "season": 2026,
                    "round": 1,
                    "position": 1,
                    "points": 43,
                },
                {
                    "id": 6,
                    "entity_id": 7,
                    "type": "constructor",
                    "season": 2026,
                    "round": 2,
                    "position": 1,
                    "points": 76,
                },
                {
                    "id": 7,
                    "entity_id": 8,
                    "type": "constructor",
                    "season": 2026,
                    "round": 1,
                    "position": 2,
                    "points": 0,
                },
                {
                    "id": 8,
                    "entity_id": 8,
                    "type": "constructor",
                    "season": 2026,
                    "round": 2,
                    "position": 2,
                    "points": 0,
                },
            ],
            "drivers": [
                {"id": 1, "ref": "russell", "forename": "George", "surname": "Russell"},
                {
                    "id": 2,
                    "ref": "antonelli",
                    "forename": "Andrea Kimi",
                    "surname": "Antonelli",
                },
            ],
            "constructors": [
                {"id": 7, "ref": "mercedes", "name": "Mercedes"},
                {"id": 8, "ref": "ferrari", "name": "Ferrari"},
            ],
            "race_results": [
                {
                    "id": 1,
                    "race_id": 10,
                    "grid": 1,
                    "position": 1,
                    "drivers": {
                        "ref": "russell",
                        "forename": "George",
                        "surname": "Russell",
                    },
                    "constructors": {"ref": "mercedes", "name": "Mercedes"},
                },
                {
                    "id": 2,
                    "race_id": 11,
                    "grid": 3,
                    "position": 1,
                    "drivers": {
                        "ref": "antonelli",
                        "forename": "Andrea Kimi",
                        "surname": "Antonelli",
                    },
                    "constructors": {"ref": "mercedes", "name": "Mercedes"},
                },
            ],
        }
    )
    assert generate_knowledge.generate_season_pages(db, lambda s: schedule) == 1
    page = (tmp_path / "seasons" / "2026-season.md").read_text(encoding="utf-8")
    assert "Andrea Kimi Antonelli (Mercedes) won the 2026 drivers' championship" in page
    assert "George Russell led after round 1." in page
    assert (
        "- Round 2, Chinese Grand Prix: Andrea Kimi Antonelli (Mercedes) from P3"
        in page
    )
    # A season with no schedule file gets no page
    assert generate_knowledge.generate_season_pages(db, lambda s: []) == 0


@pytest.mark.parametrize(
    ("season", "rounds", "sprints"),
    [
        (2018, 21, []),
        (2019, 21, []),
        (2020, 17, []),
        (2021, 22, [10, 14, 19]),
        (2022, 22, [4, 11, 21]),
        (2023, 22, [4, 9, 12, 17, 18, 20]),
        (2024, 24, [5, 6, 11, 19, 21, 23]),
        (2025, 24, [2, 6, 13, 19, 21, 23]),
    ],
)
def test_every_past_season_has_a_calendar_only_its_page_reads(
    season: int, rounds: int, sprints: list[int]
) -> None:
    calendar = generate_knowledge._page_schedule(season)
    assert [r.round for r in calendar] == list(range(1, rounds + 1))
    assert [r.round for r in calendar if r.sprint] == sprints
    # A file among the seasons run here would change how its titles are counted
    assert load_schedule(season) == []


def test_a_title_decided_on_a_sprint_weekend_isnt_given_to_the_race_alone() -> None:
    # Verstappen settled 2023's in Qatar's sprint, the day before the Grand Prix
    whole = _season_2026()
    sprint = [replace(r, sprint=r.round == 19) for r in whole.schedule]
    page = season_page(replace(whole, schedule=sprint))
    assert page is not None
    assert "round 19, the Mexico City Grand Prix weekend, its sprint included" in page


def test_this_seasons_calendar_is_the_one_run_here() -> None:
    assert generate_knowledge._page_schedule(2026) == load_schedule(2026)
