"""A driver's championships on GET /api/v1/drivers/{ref}. A season with a
schedule file counts, in any year, only with every run round's result, once his
lead over second place can't be caught: whatever the data can't settle isn't a
title yet. A season before this year with no file counts when he leads its
latest stored standings."""

from collections.abc import Iterable, Iterator
from unittest.mock import MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes import drivers as drivers_route
from app.main import app
from app.schedule import RoundSchedule

ME, RIVAL = 1, 2
THIS_YEAR = 2026
SPRINTS_2026 = frozenset({2, 4, 5, 9, 12, 17})


def _row(driver: int, position: int, points: float | None, wins: int) -> dict:
    """One driver's standings row after a round."""
    return {"entity_id": driver, "position": position, "points": points, "wins": wins}


def _table(mine: float, rivals: float, wins: int) -> list[dict]:
    """The standings after a round: him first, the rival second, ``wins``
    Grands Prix won between them."""
    return [_row(ME, 1, mine, wins - wins // 2), _row(RIVAL, 2, rivals, wins // 2)]


def _schedule(last_round: int, sprints: Iterable[int] = ()) -> list[RoundSchedule]:
    """A schedule file of rounds 1 to ``last_round``."""
    marked = set(sprints)
    return [
        RoundSchedule(THIS_YEAR, rnd, f"Round {rnd}", "ref", rnd in marked, ())
        for rnd in range(1, last_round + 1)
    ]


def _decided(
    latest: int,
    table: list[dict],
    schedule: list[RoundSchedule],
    races: int,
    results: Iterable[int],
) -> bool:
    """This season's title after round ``latest``. The races table holds
    rounds 1 to ``races``; ``results`` are the rounds with their Grand Prix
    result stored."""
    return drivers_route._title_decided(
        ME, latest, table, schedule, set(range(1, races + 1)), set(results)
    )


def test_a_season_over_with_its_schedule_and_every_result_is_his() -> None:
    # All 23 rounds run, every result stored, and the standings after the
    # last hold all 23 Grands Prix
    schedule = _schedule(23, SPRINTS_2026)
    every = range(1, 24)

    assert _decided(23, _table(420, 418, wins=23), schedule, races=23, results=every)
    # Level on points: the final order has countback in it
    assert _decided(23, _table(420, 420, wins=23), schedule, races=23, results=every)
    # A round's result not stored, though the standings hold every win
    no_round_5 = set(every) - {5}
    assert not _decided(
        23, _table(420, 418, wins=23), schedule, races=23, results=no_round_5
    )


def test_a_lead_the_last_race_cant_close_is_his() -> None:
    # Codex round 1: 30 ahead with one race left and no sprint there (25
    # points) is decided
    table = _table(400, 370, wins=22)
    run = range(1, 23)

    assert _decided(22, table, _schedule(23, SPRINTS_2026), races=23, results=run)
    # With a sprint there too, 33 points are left: not yet
    assert not _decided(22, table, _schedule(23, {23}), races=23, results=run)


def test_no_schedule_file_is_no_title() -> None:
    # Codex round 2: no schedule file, a races table holding only the round
    # run, and a 25-18 lead after round 1
    assert not _decided(1, _table(25, 18, wins=1), [], races=1, results=[1])


def test_a_part_calendar_with_no_schedule_file_is_no_title() -> None:
    # Codex round 3: standings after round 10, the races table through round
    # 12, no schedule file, 100 ahead
    table = _table(300, 200, wins=10)
    run = range(1, 11)

    assert not _decided(10, table, [], races=12, results=run)
    # With the season's 24-round file, the 14 rounds left hold 350 points
    assert not _decided(10, table, _schedule(24), races=12, results=run)


def test_a_missing_result_or_standings_before_a_grand_prix_is_no_title() -> None:
    # Codex round 3: standings stored after round 23's sprint hold 22 Grand
    # Prix wins; round 23's result came in before them and round 1's is
    # missing; 30 ahead with round 24 (no sprint) left
    schedule = _schedule(24, {23})
    after_sprint = _table(400, 370, wins=22)

    assert not _decided(23, after_sprint, schedule, races=24, results=range(2, 24))
    # With round 1's result stored, they still lack round 23's Grand Prix
    assert not _decided(23, after_sprint, schedule, races=24, results=range(1, 24))
    # Standings that hold it: 30 ahead with 25 points left
    after_race = _table(400, 370, wins=23)
    assert _decided(23, after_race, schedule, races=24, results=range(1, 24))


def test_a_schedule_file_missing_a_round_is_no_title() -> None:
    # The races table has a round 24 the 23-round file doesn't, so the
    # points left would miss it
    assert not _decided(
        22, _table(400, 340, wins=22), _schedule(23), races=24, results=range(1, 23)
    )
    # Standings after round 24's sprint, a round neither lists yet
    assert not _decided(
        24, _table(400, 340, wins=23), _schedule(23), races=23, results=range(1, 24)
    )


def test_a_lead_no_bigger_than_the_points_left_is_no_title() -> None:
    # 50 ahead with two sprint-free rounds (50 points) left: a tie at the end
    # goes on countback, which he could lose
    schedule = _schedule(23)
    run = range(1, 22)

    assert not _decided(21, _table(400, 350, wins=21), schedule, races=23, results=run)
    assert _decided(21, _table(401, 350, wins=21), schedule, races=23, results=run)


def test_only_the_leader_with_a_known_lead_has_it() -> None:
    schedule = _schedule(23)
    rival_first = [_row(RIVAL, 1, 420, 12), _row(ME, 2, 418, 11)]

    assert not _decided(23, rival_first, schedule, races=23, results=range(1, 24))
    # No second place stored mid-season (a partial seed): the lead isn't known
    alone = [_row(ME, 1, 400, 21)]
    assert not _decided(21, alone, schedule, races=23, results=range(1, 22))


def test_a_lead_over_an_unknown_second_place_is_no_title() -> None:
    # Codex round 4: one race left (25 points) and second's points not stored
    schedule = _schedule(23)
    run = range(1, 23)

    unknown = [_row(ME, 1, 400, 11), _row(RIVAL, 2, None, 11)]
    assert not _decided(22, unknown, schedule, races=23, results=run)
    # His own points not stored
    mine = [_row(ME, 1, None, 11), _row(RIVAL, 2, 300, 11)]
    assert not _decided(22, mine, schedule, races=23, results=run)
    # Second place missing, third stored: the lead over third isn't the lead
    third = [_row(ME, 1, 400, 22), _row(RIVAL, 3, 300, 0)]
    assert not _decided(22, third, schedule, races=23, results=run)
    # With second place there, 100 ahead is decided
    second = [_row(ME, 1, 400, 22), _row(RIVAL, 2, 300, 0)]
    assert _decided(22, second, schedule, races=23, results=run)


@pytest.mark.parametrize("error", [ValueError("not json"), AttributeError("no str")])
def test_an_unreadable_schedule_isnt_read_as_no_file(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    error: Exception,
) -> None:
    def broken(_season: int) -> list[RoundSchedule]:
        raise error

    monkeypatch.setattr(drivers_route, "load_schedule", broken)

    assert drivers_route._season_schedule(2026) is None
    assert "2026" in caplog.text


class FakeTable:
    """One table query: eq and in filters, orders, a range or limit."""

    def __init__(self, rows: list[dict]) -> None:
        self.rows = rows
        self.filters: list[tuple[str, set]] = []
        self.orders: list[tuple[str, bool]] = []
        self.window: tuple[int, int] | None = None
        self.most: int | None = None

    def select(self, *_args, **_kwargs) -> "FakeTable":
        return self

    def eq(self, column: str, value: object) -> "FakeTable":
        self.filters.append((column, {value}))
        return self

    def in_(self, column: str, values: list) -> "FakeTable":
        self.filters.append((column, set(values)))
        return self

    def order(self, column: str, desc: bool = False) -> "FakeTable":
        self.orders.append((column, desc))
        return self

    def limit(self, most: int) -> "FakeTable":
        self.most = most
        return self

    def range(self, start: int, end: int) -> "FakeTable":
        self.window = (start, end)
        return self

    def execute(self) -> MagicMock:
        rows = [r for r in self.rows if all(r.get(c) in v for c, v in self.filters)]
        for column, desc in reversed(self.orders):
            rows.sort(key=lambda r: r[column], reverse=desc)
        if self.window is not None:
            rows = rows[self.window[0] : self.window[1] + 1]
        if self.most is not None:
            rows = rows[: self.most]
        return MagicMock(data=rows, count=len(rows))


class FakeDB:
    def __init__(self, tables: dict[str, list[dict]]) -> None:
        self.tables = tables

    def table(self, name: str) -> FakeTable:
        return FakeTable(self.tables[name])


def _standings(season: int, rnd: int, rows: list[dict]) -> list[dict]:
    return [{"type": "driver", "season": season, "round": rnd, **row} for row in rows]


def _race_id(rnd: int, season: int = THIS_YEAR) -> int:
    """A race's id: a serial across seasons, as in the database, never its
    round, so a test can tell the two apart."""
    return season * 100 + rnd


def _race(rnd: int, season: int = THIS_YEAR) -> dict:
    """Round ``rnd`` of ``season`` in the races table."""
    return {"id": _race_id(rnd, season), "season": season, "round": rnd}


def _winner(rnd: int, driver: int, season: int = THIS_YEAR) -> dict:
    """The winner's row of round ``rnd`` of ``season`` in race_results."""
    return {
        "id": _race_id(rnd, season),
        "race_id": _race_id(rnd, season),
        "driver_id": driver,
        "position": 1,
        "points": 25,
        "races": {"season": season, "round": rnd},
        "constructors": None,
    }


# Last season's round 24, which this season's 23-round file doesn't list: a
# races query without its season, or a winner read by race id instead of
# round, takes it in
LAST_SEASON = [_race(24, THIS_YEAR - 1)], [_winner(24, RIVAL, THIS_YEAR - 1)]


def _tables(
    standings: list[dict], results: list[dict], races: list[dict]
) -> dict[str, list[dict]]:
    return {
        "drivers": [{"id": ME, "ref": "me", "forename": "Test", "surname": "Me"}],
        "race_results": [*LAST_SEASON[1], *results],
        "qualifying_results": [],
        "standings": [{"id": i, **row} for i, row in enumerate(standings)],
        "races": [*LAST_SEASON[0], *races],
    }


@pytest.fixture
def this_season(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """This year is 2026, whose schedule file has its 23 rounds and six
    sprints; no other season has one."""
    monkeypatch.setattr(drivers_route, "_this_year", lambda: THIS_YEAR)
    monkeypatch.setattr(
        drivers_route,
        "load_schedule",
        lambda season: _schedule(23, SPRINTS_2026) if season == THIS_YEAR else [],
    )
    yield
    app.dependency_overrides.clear()


async def _championships(tables: dict[str, list[dict]]) -> int:
    app.dependency_overrides[drivers_route.get_db] = lambda: FakeDB(tables)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        resp = await client.get("/api/v1/drivers/me")
    assert resp.status_code == 200
    return resp.json()["career_stats"]["championships"]


async def test_the_profile_counts_past_titles_not_a_lead(this_season: None) -> None:
    standings = [
        # 2024: he led after round 20, not after its last stored round
        *_standings(2024, 20, [_row(ME, 1, 300, 8), _row(RIVAL, 2, 290, 7)]),
        *_standings(2024, 24, [_row(RIVAL, 1, 400, 10), _row(ME, 2, 390, 9)]),
        # 2025: he led after its last stored round
        *_standings(2025, 24, [_row(ME, 1, 423, 8), _row(RIVAL, 2, 421, 7)]),
        # This season: he leads after round 1 of 23
        *_standings(THIS_YEAR, 1, _table(25, 18, wins=1)),
    ]
    tables = _tables(
        standings, results=[_winner(1, ME)], races=[_race(r) for r in range(1, 24)]
    )

    assert await _championships(tables) == 1


async def test_a_past_season_counts_only_at_its_latest_stored_round(
    this_season: None,
) -> None:
    # Codex round 5: 2025 has no schedule file; he led after round 23, and
    # round 24's standings came in without their leader's row
    standings = [
        *_standings(2025, 23, [_row(ME, 1, 400, 12), _row(RIVAL, 2, 390, 11)]),
        *_standings(2025, 24, [_row(ME, 2, 405, 12)]),
    ]
    tables = _tables(standings, results=[], races=[])

    assert await _championships(tables) == 0


async def test_this_year_with_no_schedule_file_is_no_title(
    this_season: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    # This season's file gone: a lead after its last round isn't a title
    monkeypatch.setattr(drivers_route, "load_schedule", lambda _season: [])
    tables = _tables(
        _standings(THIS_YEAR, 23, _table(420, 418, wins=23)),
        results=[_winner(rnd, ME if rnd % 2 else RIVAL) for rnd in range(1, 24)],
        races=[_race(r) for r in range(1, 24)],
    )

    assert await _championships(tables) == 0


async def test_a_season_run_here_with_no_file_is_no_title_after_its_year(
    this_season: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Blind round 7: next season is refreshed round by round but its schedule
    # file is never written. A year on, its last stored leader isn't champion:
    # its standings may stop short of its last race
    later = THIS_YEAR + 1
    monkeypatch.setattr(drivers_route, "_this_year", lambda: later + 1)
    tables = _tables(
        _standings(later, 23, _table(420, 418, wins=23)), results=[], races=[]
    )

    assert await _championships(tables) == 0


async def test_the_profile_counts_this_season_once_over_with_every_result(
    this_season: None,
) -> None:
    winners = [_winner(rnd, ME if rnd % 2 else RIVAL) for rnd in range(1, 24)]
    standings = [
        # The round before, and last season's round 23 (the rival's title): a
        # standings query without its round or its season takes them in
        *_standings(THIS_YEAR, 22, _table(400, 395, wins=22)),
        *_standings(THIS_YEAR - 1, 23, [_row(RIVAL, 1, 410, 12), _row(ME, 2, 380, 9)]),
        *_standings(THIS_YEAR, 23, _table(420, 418, wins=23)),
    ]
    tables = _tables(standings, results=winners, races=[_race(r) for r in range(1, 24)])

    assert await _championships(tables) == 1
    # Round 5's result not stored: not yet
    tables["race_results"] = [w for w in winners if w["race_id"] != _race_id(5)]
    assert await _championships(tables) == 0


async def test_a_season_with_its_file_isnt_a_title_on_jan_1_unfinished(
    this_season: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Codex round 4: data stopped after round 1, and the year turns. The
    # season's file still lists 22 rounds to come
    monkeypatch.setattr(drivers_route, "_this_year", lambda: THIS_YEAR + 1)
    tables = _tables(
        _standings(THIS_YEAR, 1, _table(25, 18, wins=1)),
        results=[_winner(1, ME)],
        races=[_race(r) for r in range(1, 24)],
    )

    assert await _championships(tables) == 0
    # The whole season stored: his
    tables = _tables(
        _standings(THIS_YEAR, 23, _table(420, 418, wins=23)),
        results=[_winner(rnd, ME if rnd % 2 else RIVAL) for rnd in range(1, 24)],
        races=[_race(r) for r in range(1, 24)],
    )
    assert await _championships(tables) == 1


async def test_a_past_season_with_an_unreadable_file_is_no_title(
    this_season: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(_season: int) -> list[RoundSchedule]:
        raise ValueError("not json")

    monkeypatch.setattr(drivers_route, "_this_year", lambda: THIS_YEAR + 1)
    monkeypatch.setattr(drivers_route, "load_schedule", broken)
    tables = _tables(
        _standings(THIS_YEAR, 23, _table(420, 418, wins=23)),
        results=[_winner(rnd, ME if rnd % 2 else RIVAL) for rnd in range(1, 24)],
        races=[_race(r) for r in range(1, 24)],
    )

    assert await _championships(tables) == 0


class _CountingTable(FakeTable):
    """A table query that logs how many rows it hands back."""

    def __init__(self, rows: list[dict], log: list[int]) -> None:
        super().__init__(rows)
        self.log = log

    def execute(self) -> MagicMock:
        result = super().execute()
        self.log.append(len(result.data))
        return result


class _CountingDB(FakeDB):
    """FakeDB that logs the rows each standings read hands back."""

    def __init__(self, tables: dict[str, list[dict]]) -> None:
        super().__init__(tables)
        self.standings_rows: list[int] = []

    def table(self, name: str) -> FakeTable:
        if name == "standings":
            return _CountingTable(self.tables[name], self.standings_rows)
        return super().table(name)


async def test_a_champions_page_reads_one_round_a_season_not_every_row(
    this_season: None,
) -> None:
    # A past champion's page read every driver's standings row in each season
    # he led, about 2,700 for a driver who led six seasons, only to find each
    # season's latest round, and sent back under 1 KB. The bandwidth guard
    # meters replies, not database reads, while Supabase's free plan meters the
    # reads (5 GB a month; past it, after an email and a grace period, every
    # API request is refused until the next billing cycle).
    # Three seasons he led all the way, 20 drivers a round, and this season won
    field = [_row(d, d, 500 - d, 0) for d in range(ME, ME + 20)]
    standings = [
        *(
            row
            for s in (2023, 2024, 2025)
            for r in range(1, 25)
            for row in _standings(s, r, field)
        ),
        *_standings(THIS_YEAR, 22, _table(400, 395, wins=22)),
        *_standings(THIS_YEAR, 23, _table(420, 418, wins=23)),
    ]
    winners = [_winner(rnd, ME if rnd % 2 else RIVAL) for rnd in range(1, 24)]
    tables = _tables(standings, results=winners, races=[_race(r) for r in range(1, 24)])
    db = _CountingDB(tables)
    app.dependency_overrides[drivers_route.get_db] = lambda: db
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        resp = await client.get("/api/v1/drivers/me")

    # The three seasons he led to the end, and this one once decided
    assert resp.json()["career_stats"]["championships"] == 4
    # His own rows twice (74 each: his season points, then the rounds he led),
    # one row for each led season's latest round (4) and this season's last
    # table (2), not the 1,444 rows of those seasons
    assert sum(db.standings_rows) == 74 + 74 + 4 + 2
    assert max(db.standings_rows) == 74
