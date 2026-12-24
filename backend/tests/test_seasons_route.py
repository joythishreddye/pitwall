"""GET /api/v1/seasons: every season, even past PostgREST's 1,000-row cap.
GET /api/v1/seasons/{year}/races: the calendar in round order, each race with
its winner."""

from collections.abc import Iterator
from unittest.mock import MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes import seasons as seasons_route
from app.main import app

ROW_CAP = 1000


class FakeRaces:
    """The races table, capping each response at 1,000 rows like PostgREST."""

    def __init__(self, rows: list[dict]) -> None:
        self.rows = rows
        self._range: tuple[int, int] | None = None

    def table(self, name: str) -> "FakeRaces":
        assert name == "races"
        self._range = None
        return self

    def select(self, *_args, **_kwargs) -> "FakeRaces":
        return self

    def order(self, column: str, **_kwargs) -> "FakeRaces":
        assert column == "id"
        self.rows = sorted(self.rows, key=lambda r: r["id"])
        return self

    def range(self, start: int, end: int) -> "FakeRaces":
        self._range = (start, end)
        return self

    def execute(self) -> MagicMock:
        start, end = self._range or (0, len(self.rows) - 1)
        page = self.rows[start : end + 1][:ROW_CAP]
        return MagicMock(data=page)


@pytest.fixture
def races_db() -> Iterator[FakeRaces]:
    # 1,050 races: 1,000 modern ones first by id, then fifty from 1950.
    modern = [{"id": i, "season": 2018 + i % 9} for i in range(1, 1001)]
    old = [{"id": 1000 + i, "season": 1950} for i in range(1, 51)]
    db = FakeRaces(modern + old)
    app.dependency_overrides[seasons_route.get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


async def test_list_seasons_reads_past_the_row_cap(races_db: FakeRaces) -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/seasons")

    assert response.status_code == 200
    seasons = {s["year"]: s["race_count"] for s in response.json()}
    assert seasons[1950] == 50
    assert sum(seasons.values()) == 1050
    assert list(seasons) == sorted(seasons, reverse=True)


class FakeTable:
    """One table query with the calendar's filters (eq, in_ and order) and
    PostgREST's cap of 1,000 rows per response."""

    def __init__(self, rows: list[dict]) -> None:
        self.rows = rows

    def select(self, columns: str, **_kwargs) -> "FakeTable":
        # Like PostgREST, a row carries grid only when the query asks for it
        if "grid" in columns:
            return self
        return FakeTable(
            [{k: v for k, v in r.items() if k != "grid"} for r in self.rows]
        )

    def eq(self, column: str, value: object) -> "FakeTable":
        return FakeTable([r for r in self.rows if r[column] == value])

    def in_(self, column: str, values: list) -> "FakeTable":
        return FakeTable([r for r in self.rows if r[column] in values])

    def order(self, column: str, desc: bool = False) -> "FakeTable":
        return FakeTable(sorted(self.rows, key=lambda r: r[column], reverse=desc))

    def execute(self) -> MagicMock:
        return MagicMock(data=self.rows[:ROW_CAP])


class FakeDB:
    def __init__(self, tables: dict[str, list[dict]]) -> None:
        self.tables = tables

    def table(self, name: str) -> FakeTable:
        return FakeTable(self.tables[name])


SUZUKA = {
    "ref": "suzuka",
    "name": "Suzuka Circuit",
    "location": "Suzuka",
    "country": "Japan",
    "lat": 34.84,
    "lng": 136.54,
}


def _race(race_id: int, season: int, rnd: int, name: str) -> dict:
    return {
        "id": race_id,
        "season": season,
        "round": rnd,
        "name": name,
        "date": f"{season}-04-0{rnd}",
        "time": "05:00:00",
        "url": None,
        "circuits": SUZUKA,
    }


def _finish(
    race_id: int, position: int, surname: str | None, grid: int | None = 1
) -> dict:
    return {
        "race_id": race_id,
        "position": position,
        "grid": grid,
        "drivers": {"forename": "Test", "surname": surname} if surname else None,
        "constructors": {"ref": "mclaren", "name": "McLaren"},
    }


@pytest.fixture
def calendar_db() -> Iterator[FakeDB]:
    db = FakeDB(
        {
            "races": [
                # Stored out of round order, and with ids out of round order
                # too, as a race added late would be
                _race(3, 2026, 2, "Chinese Grand Prix"),
                _race(1, 2026, 3, "Japanese Grand Prix"),
                _race(2, 2026, 1, "Australian Grand Prix"),
                _race(9, 2025, 1, "Australian Grand Prix"),
            ],
            "race_results": [
                # Every earlier season's winner: past the row cap, so a winners
                # query that read P1 rows beyond this season's races would lose
                # this season's
                *(_finish(1000 + i, 1, "Hamilton") for i in range(ROW_CAP)),
                # P2 after P1, so only the P1 filter keeps Norris the winner
                _finish(2, 1, "Norris", grid=3),
                _finish(2, 2, "Piastri"),
                # Round 2's winner row lost its driver; round 3 has no results yet
                _finish(3, 1, None),
                _finish(9, 1, "Verstappen"),
            ],
        }
    )
    app.dependency_overrides[seasons_route.get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


async def _get(path: str):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path)


async def test_the_calendar_comes_in_round_order_with_each_winner(
    calendar_db: FakeDB,
) -> None:
    response = await _get("/api/v1/seasons/2026/races")

    assert response.status_code == 200
    races = response.json()
    assert [r["round"] for r in races] == [1, 2, 3]
    assert races[0]["winner"] == {
        "surname": "Norris",
        "forename": "Test",
        "constructor_ref": "mclaren",
        "constructor_name": "McLaren",
        "grid": 3,
    }
    # No driver row, no winner; a race not run yet has none either
    assert races[1]["winner"] is None
    assert races[2]["winner"] is None
    assert races[2]["circuit"]["name"] == "Suzuka Circuit"


@pytest.mark.parametrize(
    "grid", [0, None], ids=["from the pit lane", "with no grid place stored"]
)
async def test_the_winners_grid_place_is_passed_on_as_stored(
    calendar_db: FakeDB, grid: int | None
) -> None:
    calendar_db.tables["race_results"] = [_finish(2, 1, "Norris", grid=grid)]

    response = await _get("/api/v1/seasons/2026/races")

    assert response.status_code == 200
    # 0 stays 0, never null
    assert response.json()[0]["winner"]["grid"] == grid


async def test_a_season_with_no_races_404s(calendar_db: FakeDB) -> None:
    assert (await _get("/api/v1/seasons/2031/races")).status_code == 404
