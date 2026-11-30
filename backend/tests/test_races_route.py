"""GET /api/v1/races/{id}/laps: every lap of a race, past PostgREST's 1,000-row
cap (a full race is about 20 drivers x 57 laps). Also each race's date at its
circuit, on the race page, the season's calendar and a driver's results, the
race page's pit stops (/strategy) and its results order."""

from collections.abc import Iterator
from unittest.mock import MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes import drivers as drivers_route
from app.api.routes import races as races_route
from app.api.routes import seasons as seasons_route
from app.main import app

ROW_CAP = 1000
RACE_ID = 170
DRIVERS = 20
LAPS = 57


class FakeTable:
    """One table query: filters, orders, a range or limit, and PostgREST's cap
    of 1,000 rows per response."""

    def __init__(self, rows: list[dict]) -> None:
        self.rows = rows
        self.filters: list[tuple[str, object]] = []
        self.members: list[tuple[str, list]] = []
        self.orders: list[tuple[str, bool]] = []
        self.window: tuple[int, int] | None = None
        self.most: int | None = None

    def select(self, *_args, **_kwargs) -> "FakeTable":
        return self

    def eq(self, column: str, value: object) -> "FakeTable":
        self.filters.append((column, value))
        return self

    def in_(self, column: str, values: list) -> "FakeTable":
        self.members.append((column, values))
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
        rows = [r for r in self.rows if all(r[c] == v for c, v in self.filters)]
        rows = [r for r in rows if all(r[c] in v for c, v in self.members)]
        for column, desc in reversed(self.orders):
            # Postgres's defaults: nulls last going up, first going down
            rows.sort(key=lambda r: (r[column] is None, r[column] or 0), reverse=desc)
        if self.window is not None:
            rows = rows[self.window[0] : self.window[1] + 1]
        if self.most is not None:
            rows = rows[: self.most]
        return MagicMock(data=rows[:ROW_CAP])


class FakeDB:
    def __init__(self, tables: dict[str, list[dict]]) -> None:
        self.tables = tables

    def table(self, name: str) -> FakeTable:
        return FakeTable(self.tables[name])


def _driver(driver_id: int) -> dict:
    return {
        "id": driver_id,
        "ref": f"driver_{driver_id}",
        "forename": "Test",
        "surname": f"Driver {driver_id}",
    }


@pytest.fixture
def race_db() -> Iterator[FakeDB]:
    laps = [
        {
            "race_id": RACE_ID,
            "driver_id": driver_id,
            "lap_number": lap,
            "time_millis": 90_000 + lap,
            "drivers": _driver(driver_id),
        }
        # Stored in lap order, as an ingest writes them, not driver order
        for lap in range(1, LAPS + 1)
        for driver_id in range(1, DRIVERS + 1)
    ]
    db = FakeDB(
        {
            "races": [{"id": RACE_ID}],
            "drivers": [_driver(i) for i in range(1, DRIVERS + 1)],
            "lap_summaries": laps,
        }
    )
    app.dependency_overrides[races_route.get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


async def _get(path: str):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path)


async def test_race_laps_read_past_the_row_cap(race_db: FakeDB) -> None:
    response = await _get(f"/api/v1/races/{RACE_ID}/laps")

    assert response.status_code == 200
    drivers = response.json()
    assert [d["driver"]["id"] for d in drivers] == list(range(1, DRIVERS + 1))
    for entry in drivers:
        assert [lap["lap_number"] for lap in entry["laps"]] == list(range(1, LAPS + 1))


async def test_race_laps_for_one_driver(race_db: FakeDB) -> None:
    response = await _get(f"/api/v1/races/{RACE_ID}/laps?driver_ref=driver_20")

    assert response.status_code == 200
    [entry] = response.json()
    assert entry["driver"]["ref"] == "driver_20"
    assert len(entry["laps"]) == LAPS


async def test_race_laps_404_for_an_unknown_race_or_driver(race_db: FakeDB) -> None:
    assert (await _get("/api/v1/races/999/laps")).status_code == 404
    unknown = await _get(f"/api/v1/races/{RACE_ID}/laps?driver_ref=nobody")
    assert unknown.status_code == 404


# Las Vegas 2026 as stored: Saturday 20:00 local is Sunday 04:00 UTC
VEGAS = {
    "id": 194,
    "season": 2026,
    "round": 21,
    "name": "Las Vegas Grand Prix",
    "date": "2026-11-22",
    "time": "04:00:00",
    "url": None,
    "circuits": {
        "id": 80,
        "ref": "vegas",
        "name": "Las Vegas Strip Street Circuit",
        "location": "Las Vegas",
        "country": "United States",
        "lat": 36.11,
        "lng": -115.17,
    },
}
QATAR = {
    **VEGAS,
    "id": 195,
    "round": 22,
    "name": "Qatar Grand Prix",
    "date": "2026-11-29",
    "time": "16:00:00",
    "circuits": {**VEGAS["circuits"], "id": 78, "ref": "losail", "name": "Losail"},
}


# Las Vegas 2024 as Jolpica stored it before its override: the local date
# (Saturday the 23rd) with the UTC time
VEGAS_2024 = {**VEGAS, "id": 147, "season": 2024, "round": 22}
VEGAS_2024.update(date="2024-11-23", time="06:00:00")


@pytest.fixture
def calendar_db() -> Iterator[FakeDB]:
    db = FakeDB({"races": [VEGAS, QATAR, VEGAS_2024], "race_results": []})
    app.dependency_overrides[races_route.get_db] = lambda: db
    app.dependency_overrides[seasons_route.get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


async def test_a_race_page_gives_the_day_at_the_circuit(calendar_db: FakeDB) -> None:
    body = (await _get("/api/v1/races/194")).json()
    # the stored UTC date stays as it was, beside the local one
    assert (body["date"], body["local_date"]) == ("2026-11-22", "2026-11-21")
    body = (await _get("/api/v1/races/195")).json()
    assert (body["date"], body["local_date"]) == ("2026-11-29", "2026-11-29")
    # a row stored before its override still reads Saturday
    body = (await _get("/api/v1/races/147")).json()
    assert body["local_date"] == "2024-11-23"


async def test_the_calendar_gives_each_race_its_day_at_the_circuit(
    calendar_db: FakeDB,
) -> None:
    races = (await _get("/api/v1/seasons/2026/races")).json()
    assert [(r["round"], r["local_date"]) for r in races] == [
        (21, "2026-11-21"),
        (22, "2026-11-29"),
    ]


def _result(race: dict) -> dict:
    # A driver's result as the results route reads it, with its race embedded
    keys = ("id", "name", "season", "round", "date", "time")
    return {
        "race_id": race["id"],
        "driver_id": 1,
        "grid": 1,
        "position": 1,
        "position_text": "1",
        "points": 25,
        "laps": 50,
        "status": "Finished",
        "time_millis": None,
        "fastest_lap_rank": None,
        "races": {
            **{k: race[k] for k in keys},
            "circuits": {"ref": race["circuits"]["ref"]},
        },
        "constructors": {"name": "Mercedes"},
    }


@pytest.fixture
def results_db() -> Iterator[FakeDB]:
    db = FakeDB(
        {
            "drivers": [{"id": 1, "ref": "russell"}],
            "race_results": [_result(r) for r in (VEGAS, QATAR, VEGAS_2024)],
        }
    )
    app.dependency_overrides[drivers_route.get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


async def test_a_drivers_results_give_each_race_its_day_at_the_circuit(
    results_db: FakeDB,
) -> None:
    body = (await _get("/api/v1/drivers/russell/results?season=2026")).json()
    assert [(r["round"], r["date"], r["local_date"]) for r in body["results"]] == [
        (22, "2026-11-29", "2026-11-29"),
        (21, "2026-11-22", "2026-11-21"),
    ]
    # the 2024 row as stored before its override still reads Saturday
    body = (await _get("/api/v1/drivers/russell/results?season=2024")).json()
    assert [r["local_date"] for r in body["results"]] == ["2024-11-23"]


def _stop(driver_id: int, stop: int, lap: int, ms: int | None, race_id: int = RACE_ID):
    return {
        "race_id": race_id,
        "driver_id": driver_id,
        "stop_number": stop,
        "lap": lap,
        "duration_ms": ms,
        "drivers": _driver(driver_id),
    }


@pytest.fixture
def stops_db() -> Iterator[FakeDB]:
    stops = [
        # Stored out of order, as two ingests can leave them
        _stop(2, 2, 40, 2_400),
        {**_stop(1, 1, 18, 2_300), "drivers": {**_driver(1), "number": 44}},
        _stop(2, 1, 15, None),
        _stop(1, 1, 20, 2_100, race_id=RACE_ID + 1),
        # A stop whose driver row is gone
        {**_stop(3, 1, 22, 2_500), "drivers": None},
    ]
    db = FakeDB({"races": [{"id": RACE_ID}, {"id": RACE_ID + 2}], "pit_stops": stops})
    app.dependency_overrides[races_route.get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


async def test_pit_stops_come_per_driver_in_stop_order(stops_db: FakeDB) -> None:
    response = await _get(f"/api/v1/races/{RACE_ID}/strategy")

    assert response.status_code == 200
    body = response.json()
    assert [d["driver"]["id"] for d in body] == [1, 2, 3]
    assert body[0]["driver"]["number"] == "44"
    assert body[0]["pit_stops"] == [{"stop_number": 1, "lap": 18, "duration_ms": 2_300}]
    assert body[1]["pit_stops"] == [
        {"stop_number": 1, "lap": 15, "duration_ms": None},
        {"stop_number": 2, "lap": 40, "duration_ms": 2_400},
    ]
    # The stop stays, under the driver id it was stored with
    assert body[2]["driver"] == {
        "id": 3,
        "ref": "",
        "forename": "Unknown",
        "surname": "",
        "code": None,
        "number": None,
        "nationality": None,
    }
    assert body[2]["pit_stops"] == [{"stop_number": 1, "lap": 22, "duration_ms": 2_500}]


async def test_pit_stops_for_a_race_without_any_or_an_unknown_race(
    stops_db: FakeDB,
) -> None:
    empty = await _get(f"/api/v1/races/{RACE_ID + 2}/strategy")
    assert empty.status_code == 200
    assert empty.json() == []
    assert (await _get("/api/v1/races/999/strategy")).status_code == 404


def _finish(driver_id: int, position: int | None, points: float, status: str) -> dict:
    return {
        "race_id": QATAR["id"],
        "grid": driver_id,
        "position": position,
        "position_text": str(position) if position else "R",
        "points": points,
        "laps": 57 if position else 30,
        "status": status,
        "time_millis": None,
        "fastest_lap_rank": None,
        "drivers": _driver(driver_id),
        "constructors": {"id": 9, "ref": "mercedes", "name": "Mercedes"},
    }


@pytest.fixture
def results_page_db() -> Iterator[FakeDB]:
    finishes = [
        _finish(3, None, 0, "Accident"),
        _finish(2, 2, 18, "Finished"),
        _finish(1, 1, 25, "Finished"),
        {**_finish(4, 3, 15.5, "Finished"), "drivers": None, "constructors": None},
        {**_finish(5, 1, 25, "Finished"), "race_id": VEGAS["id"]},
    ]
    db = FakeDB({"races": [VEGAS, QATAR], "race_results": finishes})
    app.dependency_overrides[races_route.get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


async def test_a_race_page_lists_finishers_in_order_then_the_unclassified(
    results_page_db: FakeDB,
) -> None:
    response = await _get(f"/api/v1/races/{QATAR['id']}")

    assert response.status_code == 200
    body = response.json()
    assert body["circuit"]["name"] == "Losail"
    rows = [
        (r["position"], r["driver"]["id"], r["points"], r["status"])
        for r in body["results"]
    ]
    assert rows == [
        (1, 1, 25.0, "Finished"),
        (2, 2, 18.0, "Finished"),
        (3, 0, 15.5, "Finished"),
        (None, 3, 0.0, "Accident"),
    ]
    # A result whose driver and team rows are gone still shows, named Unknown
    assert body["results"][2]["driver"]["forename"] == "Unknown"
    assert body["results"][2]["constructor"]["name"] == "Unknown"
    assert body["results"][3]["position_text"] == "R"


async def test_a_race_page_404s_for_an_unknown_race(results_page_db: FakeDB) -> None:
    assert (await _get("/api/v1/races/999")).status_code == 404
