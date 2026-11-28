"""A driver's championships on GET /api/v1/drivers/{ref}: a season counts once
it's over, or once his lead can't be caught, never just for leading it."""

from collections.abc import Iterator
from unittest.mock import MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes import drivers as drivers_route
from app.main import app

ME, RIVAL = 1, 2


def _standing(season: int, rnd: int, driver: int, position: int, points: float):
    return {
        "season": season,
        "round": rnd,
        "entity_id": driver,
        "position": position,
        "points": points,
    }


def _won(top_two: list[dict], last_round: int) -> bool:
    return drivers_route._won_title(ME, top_two, list(range(1, last_round + 1)))


def test_leading_the_final_round_wins_the_title() -> None:
    top_two = [_standing(2025, 24, ME, 1, 423), _standing(2025, 24, RIVAL, 2, 421)]

    assert _won(top_two, last_round=24)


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
        "race_results": [
            {
                "driver_id": ME,
                "race_id": 1,
                "position": 1,
                "points": 25,
                "races": {"season": 2027, "round": 1},
                "constructors": None,
            }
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
