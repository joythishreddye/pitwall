"""A driver's championships on GET /api/v1/drivers/{ref}: a season counts once
it's over, or once his lead can't be caught, never just for leading it."""

from collections.abc import Iterator
from unittest.mock import MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes import drivers as drivers_route
from app.main import app
from app.schedule import RoundSchedule

ME, RIVAL = 1, 2


def _standing(season: int, rnd: int, driver: int, position: int, points: float):
    return {
        "season": season,
        "round": rnd,
        "entity_id": driver,
        "position": position,
        "points": points,
    }


def _schedule(last_round: int, sprints: set[int]) -> list[RoundSchedule]:
    return [
        RoundSchedule(2026, rnd, f"Round {rnd}", "ref", rnd in sprints, ())
        for rnd in range(1, last_round + 1)
    ]


def _won(
    top_two: list[dict],
    last_round: int,
    schedule: list[RoundSchedule] | None = None,
    latest_raced: bool = True,
    past_season: bool = False,
) -> bool:
    """A season still running with no schedule file, unless told otherwise; the
    races table holds rounds 1 to ``last_round``."""
    return drivers_route._won_title(
        ME,
        top_two,
        list(range(1, last_round + 1)),
        schedule or [],
        latest_raced,
        past_season,
    )


def test_leading_the_final_round_wins_the_title() -> None:
    top_two = [_standing(2025, 24, ME, 1, 423), _standing(2025, 24, RIVAL, 2, 421)]

    assert _won(top_two, last_round=24, past_season=True)
    # This season's: its schedule file lists the last round
    assert _won(top_two, last_round=24, schedule=_schedule(24, sprints=set()))


def test_a_calendar_of_only_the_rounds_run_is_no_proof_the_season_is_over() -> None:
    # This season, no schedule file, and the races table holds only round 1
    top_two = [_standing(2027, 1, ME, 1, 25), _standing(2027, 1, RIVAL, 2, 18)]

    assert not _won(top_two, last_round=1)
    # Nor is a schedule file that stops before the standings' round (stale)
    late = [_standing(2026, 24, ME, 1, 400), _standing(2026, 24, RIVAL, 2, 399)]
    assert not _won(late, last_round=24, schedule=_schedule(23, sprints=set()))
    # A past season is over, whatever was stored
    assert _won(top_two, last_round=1, past_season=True)


def test_leading_after_round_one_is_not_a_title() -> None:
    top_two = [_standing(2027, 1, ME, 1, 25), _standing(2027, 1, RIVAL, 2, 18)]

    assert not _won(top_two, last_round=24)


def test_a_lead_bigger_than_the_points_left_is_a_title() -> None:
    # 2026 after Las Vegas: 98 ahead with Qatar and Abu Dhabi left. Sprints
    # aren't in the races table, so both count as sprint weekends: 2 x 33 = 66
    top_two = [_standing(2026, 21, ME, 1, 402), _standing(2026, 21, RIVAL, 2, 304)]

    assert _won(top_two, last_round=23)


def test_a_lead_equal_to_the_points_left_is_not_yet_a_title() -> None:
    # A tie at the end goes to countback, which he could lose
    top_two = [_standing(2026, 21, ME, 1, 370), _standing(2026, 21, RIVAL, 2, 304)]

    assert not _won(top_two, last_round=23)


def test_leading_earlier_but_not_the_latest_round_is_not_a_title() -> None:
    top_two = [
        _standing(2026, 20, ME, 1, 390),
        _standing(2026, 20, RIVAL, 2, 380),
        _standing(2026, 21, RIVAL, 1, 405),
        _standing(2026, 21, ME, 2, 390),
    ]

    assert not _won(top_two, last_round=21)


def test_no_second_place_stored_is_not_a_decided_title() -> None:
    # A partial seed: without second place the lead isn't known
    assert not _won([_standing(2026, 21, ME, 1, 402)], last_round=23)


def test_a_lead_the_last_race_cant_close_is_a_title() -> None:
    # 30 ahead with one race left and no sprint there: 25 points left
    top_two = [_standing(2026, 22, ME, 1, 400), _standing(2026, 22, RIVAL, 2, 370)]

    assert _won(top_two, 23, _schedule(23, sprints={2, 4, 5, 9, 12, 17}))


def test_a_sprint_weekend_left_keeps_its_points_in_play() -> None:
    # The same lead with a sprint at the last race: 33 points left
    top_two = [_standing(2026, 22, ME, 1, 400), _standing(2026, 22, RIVAL, 2, 370)]

    assert not _won(top_two, 23, _schedule(23, sprints={23}))


def test_without_a_schedule_every_race_left_counts_as_a_sprint() -> None:
    # The same lead, no schedule file: 33 points left, so not yet
    top_two = [_standing(2026, 22, ME, 1, 400), _standing(2026, 22, RIVAL, 2, 370)]

    assert not _won(top_two, 23)


def test_a_round_only_the_schedule_lists_is_still_to_come() -> None:
    # The races table stops at round 22; the schedule has a round 23
    top_two = [_standing(2026, 22, ME, 1, 400), _standing(2026, 22, RIVAL, 2, 390)]

    assert not _won(top_two, 22, _schedule(23, sprints=set()))


def test_the_last_rounds_sprint_alone_is_not_a_title() -> None:
    # Standings stored after the last round's sprint, before its Grand Prix
    top_two = [_standing(2026, 23, ME, 1, 400), _standing(2026, 23, RIVAL, 2, 399)]

    assert not _won(top_two, 23, _schedule(23, sprints={23}), latest_raced=False)
    assert _won(top_two, 23, _schedule(23, sprints={23}), latest_raced=True)
    # A past season is over (a Grand Prix called off after its sprint has none)
    assert _won(top_two, 23, latest_raced=False, past_season=True)


def test_a_grand_prix_still_to_run_after_its_sprint_counts_as_left() -> None:
    # Stored after round 22's sprint: its Grand Prix and round 23 are left, 50
    # points (22's sprint is in the points already)
    top_two = [_standing(2026, 22, ME, 1, 400), _standing(2026, 22, RIVAL, 2, 360)]
    schedule = _schedule(23, sprints={22})

    assert not _won(top_two, 23, schedule, latest_raced=False)
    assert _won(top_two, 23, schedule, latest_raced=True)


def test_an_unreadable_schedule_counts_as_none(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def broken(_season: int) -> list[RoundSchedule]:
        raise ValueError("not json")

    monkeypatch.setattr(drivers_route, "load_schedule", broken)

    assert drivers_route._season_schedule(2026) == []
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


def _gp_db(results_through: int, wins_at_latest: int) -> FakeDB:
    """2026, rounds 1 to 23 (race id = round); Grand Prix results stored for
    rounds 1 to ``results_through``; standings after round 21."""
    return FakeDB(
        {
            "race_results": [
                {"id": rnd, "race_id": rnd} for rnd in range(1, results_through + 1)
            ],
            "standings": [
                {
                    "id": 1,
                    "type": "driver",
                    "season": 2026,
                    "round": 21,
                    "wins": wins_at_latest,
                }
            ],
        }
    )


RACE_IDS = {rnd: rnd for rnd in range(1, 24)}


def test_a_round_with_its_grand_prix_in_counts_as_run() -> None:
    db = _gp_db(results_through=21, wins_at_latest=21)

    assert drivers_route._grand_prix_in(db, 2026, 21, RACE_IDS)


def test_standings_a_win_short_of_the_results_are_from_before_the_grand_prix() -> None:
    # Round 21's result is in, but its standings were stored after its sprint
    db = _gp_db(results_through=21, wins_at_latest=20)

    assert not drivers_route._grand_prix_in(db, 2026, 21, RACE_IDS)


def test_a_round_with_no_grand_prix_result_is_not_run() -> None:
    db = _gp_db(results_through=20, wins_at_latest=20)

    assert not drivers_route._grand_prix_in(db, 2026, 21, RACE_IDS)
    assert not drivers_route._grand_prix_in(db, 2026, 30, RACE_IDS)


@pytest.fixture
def champion_db() -> Iterator[None]:
    """He won 2025 at its last round; 2027 has one round run, and he leads it."""
    standings = [
        _standing(2025, 24, ME, 1, 423),
        _standing(2025, 24, RIVAL, 2, 421),
        _standing(2027, 1, ME, 1, 25),
        _standing(2027, 1, RIVAL, 2, 18),
    ]
    races = [
        {"season": season, "round": rnd}
        for season in (2025, 2027)
        for rnd in range(1, 25)
    ]
    tables = {
        "drivers": [{"id": ME, "ref": "me", "forename": "Test", "surname": "Me"}],
        # Race ids follow the races list below: 2025's round 24 is 23, 2027's
        # round 1 is 24
        "race_results": [
            {
                "id": race_id,
                "driver_id": ME,
                "race_id": race_id,
                "position": 1,
                "points": 25,
                "races": {"season": season, "round": rnd},
                "constructors": None,
            }
            for race_id, season, rnd in ((23, 2025, 24), (24, 2027, 1))
        ],
        "qualifying_results": [],
        "standings": [
            {"id": i, "type": "driver", **row} for i, row in enumerate(standings)
        ],
        "races": [{"id": i, **row} for i, row in enumerate(races)],
    }
    app.dependency_overrides[drivers_route.get_db] = lambda: FakeDB(tables)
    yield
    app.dependency_overrides.clear()


async def test_the_profile_counts_won_titles_not_a_lead(champion_db: None) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        resp = await client.get("/api/v1/drivers/me")

    assert resp.status_code == 200
    assert resp.json()["career_stats"]["championships"] == 1
