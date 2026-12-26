"""A season's championship after every round, for every driver and team."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import HTTPException

from app.api.routes import standings
from app.api.routes.standings import get_season_table
from tests.fake_supabase import FakeSupabase

ANT, HAM, DOO = 1, 2, 3
MERCEDES, FERRARI, ALPINE = 7, 8, 9
REFS = {MERCEDES: "mercedes", FERRARI: "ferrari", ALPINE: "alpine"}


@pytest.fixture(autouse=True)
def _nothing_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(standings, "_season_tables", {})


def _result(rid: int, race_id: int, driver: int, team: int, ended: str) -> dict:
    return {
        "id": rid,
        "race_id": race_id,
        "driver_id": driver,
        "constructor_id": team,
        "position_text": ended,
        "constructors": {"ref": REFS[team]},
    }


def _standing(
    kind: str, rnd: int, entity: int, position: int, points: float, wins: int = 0
) -> dict:
    return {
        "id": rnd * 100 + entity + (50 if kind == "constructor" else 0),
        "season": 2026,
        "round": rnd,
        "type": kind,
        "entity_id": entity,
        "position": position,
        "points": points,
        "wins": wins,
    }


# Round 2 is a sprint weekend: Hamilton wins the sprint, is second in the Grand Prix
# and changes teams after it. It's Doohan's first weekend, and he doesn't start.
RESULTS = [
    _result(1, 11, ANT, MERCEDES, "1"),
    _result(2, 11, HAM, MERCEDES, "R"),
    # out of round order, as a read can come back
    _result(3, 13, HAM, FERRARI, "1"),
    _result(4, 13, ANT, MERCEDES, "2"),
    _result(5, 12, ANT, MERCEDES, "1"),
    _result(6, 12, HAM, MERCEDES, "2"),
    _result(7, 12, DOO, ALPINE, "W"),
]
TABLES = [
    _standing("driver", 1, ANT, 1, 25, 1),
    _standing("driver", 1, HAM, 2, 0),
    _standing("driver", 2, ANT, 1, 57, 2),
    _standing("driver", 2, HAM, 2, 26),
    _standing("driver", 2, DOO, 3, 0),
    _standing("driver", 3, ANT, 1, 75, 2),
    _standing("driver", 3, HAM, 2, 51, 1),
    _standing("driver", 3, DOO, 3, 0),
    _standing("constructor", 1, MERCEDES, 1, 25, 1),
    _standing("constructor", 2, MERCEDES, 1, 83, 2),
    _standing("constructor", 2, ALPINE, 2, 0),
    _standing("constructor", 3, MERCEDES, 1, 101, 2),
    _standing("constructor", 3, FERRARI, 2, 25, 1),
    _standing("constructor", 3, ALPINE, 3, 0),
]


def _db(tables: list[dict] = TABLES, results: list[dict] = RESULTS) -> FakeSupabase:
    return FakeSupabase(
        {
            "races": [
                {"id": 10 + rnd, "season": 2026, "round": rnd} for rnd in (1, 2, 3, 4)
            ],
            "race_results": results,
            "standings": tables,
            "drivers": [
                {
                    "id": did,
                    "ref": ref,
                    "code": code,
                    "forename": forename,
                    "surname": ref.title(),
                }
                for did, ref, code, forename in (
                    (ANT, "antonelli", "ANT", "Kimi"),
                    (HAM, "hamilton", "HAM", "Lewis"),
                    (DOO, "doohan", None, "Jack"),
                )
            ],
            "constructors": [
                {"id": cid, "ref": ref, "name": ref.title()}
                for cid, ref in REFS.items()
            ],
        }
    )


def test_every_driver_has_points_a_place_and_a_result_for_every_round() -> None:
    table = get_season_table(2026, _db())

    assert table.rounds == [1, 2, 3]
    ant, ham, doo = table.drivers
    assert (ant.ref, ant.code, ant.forename, ant.surname) == (
        "antonelli",
        "ANT",
        "Kimi",
        "Antonelli",
    )
    assert (ham.position, ham.points, ham.wins) == (2, 51, 1)
    # the sprint's points are in, though the Grand Prix alone gave him 18
    assert ham.after == [0, 26, 51]
    assert ham.places == [2, 2, 2]
    assert ham.results == ["R", "2", "1"]
    # not in the table yet, not entered, and entered without starting are three things
    assert doo.code is None
    assert doo.after == [None, 0, 0]
    assert doo.places == [None, 3, 3]
    assert doo.results == [None, "W", None]


@pytest.mark.parametrize(
    ("text", "status", "laps", "ended"),
    [
        ("7", "+1 Lap", 56, "7"),
        ("R", "Collision", 0, "R"),
        ("N", "Not classified", 40, "N"),
        ("D", "Disqualified", 51, "D"),
        # Spa 2024: first across the line, then taken out of the result
        ("20", "Disqualified", 44, "D"),
        ("W", "Did not start", 0, "W"),
        # Mexico 2019: he raced 48 laps before the team called him in
        ("W", "Withdrew", 48, "R"),
        ("F", "Did not qualify", None, "W"),
        # a result with no place in it isn't the same as no result
        (None, None, 56, "U"),
        ("", "Finished", 56, "U"),
    ],
)
def test_how_a_race_ended_is_a_place_or_one_of_five_letters(
    text: str | None, status: str | None, laps: int | None, ended: str
) -> None:
    results = [
        {**r, "position_text": text, "status": status, "laps": laps}
        if r["driver_id"] == DOO
        else r
        for r in RESULTS
    ]

    doo = get_season_table(2026, _db(results=results)).drivers[2]

    assert doo.results == [None, ended, None]


def test_a_driver_who_changed_teams_keeps_both_with_the_round_he_moved() -> None:
    ham = get_season_table(2026, _db()).drivers[1]

    assert [(t.ref, t.from_round) for t in ham.teams] == [
        ("mercedes", 1),
        ("ferrari", 3),
    ]


def test_every_team_has_its_points_after_every_round() -> None:
    teams = get_season_table(2026, _db()).teams

    assert [(t.ref, t.position, t.points, t.wins) for t in teams] == [
        ("mercedes", 1, 101, 2),
        ("ferrari", 2, 25, 1),
        ("alpine", 3, 0, 0),
    ]
    assert teams[1].after == [None, None, 25]


def _without(kind: str, rnd: int) -> list[dict]:
    return [r for r in TABLES if (r["type"], r["round"]) != (kind, rnd)]


def _a_win_short(kind: str) -> list[dict]:
    """Round 3 stored after its sprint, before its Grand Prix."""
    return [
        {**r, "wins": 0} if (r["type"], r["round"], r["wins"]) == (kind, 3, 1) else r
        for r in TABLES
    ]


@pytest.mark.parametrize(
    "tables",
    [
        _without("driver", 3),
        _without("constructor", 3),
        _a_win_short("driver"),
        _a_win_short("constructor"),
    ],
)
def test_the_table_stops_at_the_last_round_both_championships_have_whole(
    tables: list[dict],
) -> None:
    table = get_season_table(2026, _db(tables))

    assert table.rounds == [1, 2]
    ham = table.drivers[1]
    assert (ham.points, ham.wins, ham.results) == (26, 0, ["R", "2"])
    assert [t.ref for t in ham.teams] == ["mercedes"]
    assert [t.ref for t in table.teams] == ["mercedes", "alpine"]


@pytest.mark.parametrize("standings_too", [False, True])
def test_the_table_stops_before_a_race_whose_results_went_missing(
    standings_too: bool,
) -> None:
    results = [r for r in RESULTS if r["race_id"] != 12]
    tables = [r for r in TABLES if r["round"] != 2 or not standings_too]

    table = get_season_table(2026, _db(tables, results))

    assert table.rounds == [1]
    assert [(d.ref, d.points, d.results) for d in table.drivers] == [
        ("antonelli", 25, ["1"]),
        ("hamilton", 0, ["R"]),
    ]


def test_the_table_stops_before_a_race_whose_winner_went_missing() -> None:
    """The rest of its results are there, and it would be told as nobody's win."""
    results = [r for r in RESULTS if r["race_id"] != 12 or r["position_text"] != "1"]
    assert len(results) == len(RESULTS) - 1

    assert get_season_table(2026, _db(TABLES, results)).rounds == [1]


def test_the_table_stops_before_a_race_whose_winner_changed_since() -> None:
    """Round 3's winner was taken out, and its standings still have the win on him."""
    ended = {HAM: "D", ANT: "1"}
    results = [
        {**r, "position_text": ended[r["driver_id"]]} if r["race_id"] == 13 else r
        for r in RESULTS
    ]

    assert get_season_table(2026, _db(results=results)).rounds == [1, 2]


def _never_run(points: dict[int, float]) -> FakeSupabase:
    """Round 2's Grand Prix was never run, and its standings hold these points."""
    # Round 3's winner is Hamilton, and nobody won round 2
    wins = {(2, ANT): 1, (2, MERCEDES): 1, (3, ANT): 1, (3, MERCEDES): 1}
    tables = [
        {
            **r,
            "wins": wins.get((r["round"], r["entity_id"]), r["wins"]),
            "points": points[r["entity_id"]] if r["round"] == 2 else r["points"],
        }
        for r in TABLES
        if r["round"] != 2 or r["entity_id"] in points
    ]
    return _db(tables, [r for r in RESULTS if r["race_id"] != 12])


@pytest.mark.parametrize("points", [{}, {ANT: 25, HAM: 0, MERCEDES: 25}])
def test_a_race_that_was_never_run_has_no_round(points: dict[int, float]) -> None:
    """Whether it has no standings, or the ones from the race before."""
    table = get_season_table(2026, _never_run(points))

    assert table.rounds == [1, 3]
    assert [d.after for d in table.drivers] == [[25, 75], [0, 51], [None, 0]]


def test_a_sprint_whose_grand_prix_was_never_run_keeps_its_points() -> None:
    table = get_season_table(2026, _never_run({ANT: 32, HAM: 8, MERCEDES: 40}))

    assert (table.rounds, table.sprints) == ([1, 2, 3], [2])
    ant, ham, _ = table.drivers
    assert (ant.after, ant.results) == ([25, 32, 75], ["1", None, "2"])
    assert (ham.after, ham.results) == ([0, 8, 51], ["R", None, "1"])


def test_a_database_that_fails_is_an_error_and_not_an_empty_season(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def down(*_: object) -> None:
        raise ConnectionError

    monkeypatch.setattr(standings, "_season_standings", down)

    with pytest.raises(ConnectionError):
        get_season_table(2026, _db())
    assert standings._season_tables == {}


@pytest.mark.parametrize("year", [2027, 2026])
def test_a_season_with_nothing_to_show_has_no_rounds(year: int) -> None:
    table = get_season_table(year, _db(results=[]))

    assert (table.season, table.rounds, table.drivers, table.teams) == (
        year,
        [],
        [],
        [],
    )


def test_a_season_is_read_once_in_ten_minutes(monkeypatch: pytest.MonkeyPatch) -> None:
    now = 1000.0
    monkeypatch.setattr(standings.time, "monotonic", lambda: now)
    db = _db()
    first = get_season_table(2026, db)
    reads = len(db.queries)
    now += 599
    assert get_season_table(2026, db) == first
    assert len(db.queries) == reads
    now += 2
    get_season_table(2026, db)
    assert len(db.queries) == 2 * reads


def test_visitors_who_ask_at_once_share_one_read(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    build = standings._build_season_table
    began = threading.Barrier(5)
    builds: list[int] = []

    def slow(db: FakeSupabase, year: int) -> standings.SeasonTable:
        builds.append(year)
        time.sleep(0.05)
        return build(db, year)

    def ask(_: int) -> standings.SeasonTable:
        began.wait()
        return get_season_table(2026, db)

    monkeypatch.setattr(standings, "_build_season_table", slow)
    db = _db()
    with ThreadPoolExecutor(5) as visitors:
        tables = list(visitors.map(ask, range(5)))

    assert builds == [2026]
    assert all(table == tables[0] for table in tables)


def test_nobody_waits_for_a_read_that_hangs(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(standings, "_WAIT_SECONDS", 0.01)
    lock = standings._season_table_locks[2026 % 16]

    with lock, pytest.raises(HTTPException) as busy:
        get_season_table(2026, _db())

    assert busy.value.status_code == 503
    assert get_season_table(2026, _db()).rounds == [1, 2, 3]


def test_a_season_with_nothing_to_show_is_asked_for_again_a_minute_later(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = 1000.0
    monkeypatch.setattr(standings.time, "monotonic", lambda: now)

    assert get_season_table(2026, _db(results=[])).rounds == []
    now += 59
    assert get_season_table(2026, _db()).rounds == []
    now += 2
    assert get_season_table(2026, _db()).rounds == [1, 2, 3]


@pytest.mark.parametrize(
    ("year", "sprints"), [(2026, [2]), (2025, [2]), (2024, []), (1999, [])]
)
def test_the_table_says_which_rounds_had_a_sprint(
    year: int, sprints: list[int]
) -> None:
    db = _db()
    for name in ("races", "standings"):
        db.tables[name] = [{**row, "season": year} for row in db.tables[name]]

    table = get_season_table(year, db)

    assert (table.rounds, table.sprints) == ([1, 2, 3], sprints)


@pytest.mark.parametrize("year", [-1, 0, 1949, 2101, 10**12])
def test_a_year_formula_1_cannot_have_is_never_asked_for_or_kept(year: int):
    db = _db()
    assert get_season_table(year, db).rounds == []
    assert db.queries == []
    assert standings._season_tables == {}
