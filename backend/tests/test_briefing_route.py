"""GET /api/v1/briefing on its nine examples, through the app."""

import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient, Response

from app.api.routes import briefing
from app.briefing.clock import View
from app.briefing.lines import RaceInfo
from app.briefing.page import TitleFightPicture, briefing_page, circuit_day
from app.briefing.snapshot import Rows, assemble, load_rows
from app.main import app
from tests.briefing_data import (
    BY_SLUG,
    EXAMPLES,
    ZONE,
    Example,
    fixture_paths,
    fixture_text,
    standings_path,
    standings_text,
)
from tests.briefing_data import tables as example_tables
from tests.fake_supabase import FakeSupabase


@pytest.fixture(autouse=True)
def _fresh_caches() -> Iterator[None]:
    briefing.clear_caches()
    yield
    briefing.clear_caches()
    app.dependency_overrides.pop(briefing.get_db, None)


async def _get(
    monkeypatch: pytest.MonkeyPatch,
    db: FakeSupabase,
    now: datetime,
    tz: str | None = ZONE,
) -> Response:
    app.dependency_overrides[briefing.get_db] = lambda: db
    monkeypatch.setattr(briefing, "_now", lambda: now)
    params = {} if tz is None else {"tz": tz}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get("/api/v1/briefing", params=params)


# Each example's view, phase, header and picture
EXPECTED = {
    "after-race-las-vegas": (
        "after_race",
        None,
        "AFTER THE RACE · ROUND 21 OF 23",
        "Verstappen wins in Las Vegas",
        "podium",
    ),
    "race-week-qatar": (
        "race_week",
        "countdown",
        "RACE WEEK · ROUND 22 OF 23",
        "Qatar Grand Prix",
        "sessions",
    ),
    "results-soon-las-vegas": (
        "race_week",
        "results_soon",
        "RACE WEEK · ROUND 21 OF 23",
        "Las Vegas Grand Prix",
        "sessions",
    ),
    "after-race-qatar": (
        "after_race",
        None,
        "AFTER THE RACE · ROUND 22 OF 23",
        "Antonelli wins in Lusail",
        "podium",
    ),
    "race-week-abu-dhabi": (
        "race_week",
        "countdown",
        "RACE WEEK · ROUND 23 OF 23",
        "Abu Dhabi Grand Prix",
        "sessions",
    ),
    "after-race-abu-dhabi": (
        "after_race",
        None,
        "AFTER THE RACE · ROUND 23 OF 23",
        "Verstappen wins in Abu Dhabi",
        "podium",
    ),
    "off-season-2026": (
        "off_season",
        None,
        "OFF-SEASON",
        "The 2026 season",
        "title_fight",
    ),
    "off-season-2027-calendar-in": (
        "off_season",
        None,
        "OFF-SEASON",
        "The 2026 season",
        "title_fight",
    ),
    "race-week-australia-2027": (
        "race_week",
        "countdown",
        "RACE WEEK · ROUND 1 OF 23",
        "Australian Grand Prix",
        "sessions",
    ),
}


@pytest.mark.parametrize("slug", [e.slug for e in EXAMPLES])
async def test_each_example_answers_its_view(
    monkeypatch: pytest.MonkeyPatch, slug: str
) -> None:
    example = BY_SLUG[slug]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    assert response.status_code == 200
    body = response.json()
    view, phase, eyebrow, title, picture = EXPECTED[slug]
    assert (body["view"], body["phase"], body["eyebrow"], body["title"]) == (
        view,
        phase,
        eyebrow,
        title,
    )
    assert body["picture"]["kind"] == picture
    assert body["zone"] == ZONE
    assert body["generatedAt"] == example.now.isoformat().replace("+00:00", "Z")
    assert body["lines"] and body["chips"]
    # CLIMBER and OUT sit in the new TEAM RADIO panel, which takes 72 (lines.py)
    assert all(
        len(line["call"]) <= (72 if line["tag"] in ("CLIMBER", "OUT") else 52)
        for line in body["lines"]
    )


async def test_after_the_race_the_podium_carries_grid_slots_and_photo_links(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    example = BY_SLUG["after-race-las-vegas"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    podium = response.json()["picture"]["podium"]
    assert [(p["code"], p["grid"]) for p in podium] == [
        ("VER", 1),
        ("NOR", 3),
        ("PIA", 17),
    ]
    # The shipped 2026 photo links file has every podium driver
    assert all(p["headshotUrl"] for p in podium)


async def test_race_week_lists_the_sessions_and_refetches_at_the_next_change(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    example = BY_SLUG["race-week-qatar"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    picture = response.json()["picture"]
    assert picture["raceStart"] == "2026-11-29T16:00:00Z"
    assert picture["sessions"][0]["state"] == "next"
    assert picture["sessions"][-1]["name"] == "race"
    # Practice 1's start, before the race week's own end
    assert response.json()["validUntil"] == picture["sessions"][0]["start"]


async def test_the_off_season_picture_is_the_title_fight(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    example = BY_SLUG["off-season-2026"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    body = response.json()
    assert body["validUntil"] is None
    drivers = body["picture"]["drivers"]
    assert len(drivers) == 5
    assert drivers[0]["driverRef"] == "antonelli"
    assert drivers[0]["rounds"] == list(range(1, 24))


async def test_the_title_fight_ends_on_each_drivers_championship_total(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 2026 has sprint weekends: the chart's last point is the standings total,
    # sprints included, not the Grands Prix' points alone
    example = BY_SLUG["off-season-2026"]
    rows = example_tables(example)
    response = await _get(monkeypatch, FakeSupabase(rows), example.now)

    ref_of = {d["id"]: d["ref"] for d in rows["drivers"]}
    totals = {
        ref_of[s["entity_id"]]: s["points"]
        for s in rows["standings"]
        if s["type"] == "driver" and s["round"] == 23
    }
    grands_prix: dict[str, float] = {}
    for x in rows["race_results"]:
        ref = ref_of[x["driver_id"]]
        grands_prix[ref] = grands_prix.get(ref, 0.0) + x["points"]
    drivers = response.json()["picture"]["drivers"]
    assert len(drivers) == 5
    assert all(d["points"][-1] == totals[d["driverRef"]] for d in drivers)
    assert any(totals[d["driverRef"]] > grands_prix[d["driverRef"]] for d in drivers)


def test_the_title_fight_keeps_the_standings_order_whatever_order_it_comes_in() -> None:
    # The progression's fallback sorts by points alone, so two drivers level on
    # points may come in either order; the final table reads its positions off
    # this list, so it follows the standings (which break ties on wins)
    example = BY_SLUG["off-season-2026"]
    db = FakeSupabase(example_tables(example))
    moment = assemble(load_rows(db), example.now)
    series = briefing.title_fight(db, 2026)

    page = briefing_page(
        moment,
        example.now,
        ZONE,
        lambda _code: None,
        lambda _season: list(reversed(series)),
    )

    assert isinstance(page.picture, TitleFightPicture)
    refs = [d.driver_ref for d in page.picture.drivers]
    assert refs == [d.driver_ref for d in series]


def test_a_title_fight_that_disagrees_with_the_standings_is_left_out(
    caplog: pytest.LogCaptureFixture,
) -> None:
    example = BY_SLUG["off-season-2026"]
    db = FakeSupabase(example_tables(example))
    moment = assemble(load_rows(db), example.now)
    series = briefing.title_fight(db, 2026)
    # The leader's series without his last sprint: 8 points short
    first = series[0]
    points = [*first.points[:-1], first.points[-1] - 8]
    fight = [first.model_copy(update={"points": points}), *series[1:]]

    page = briefing_page(
        moment, example.now, ZONE, lambda _code: None, lambda _season: fight
    )

    assert isinstance(page.picture, TitleFightPicture)
    assert page.picture.drivers == []
    assert "title fight" in caplog.text


@pytest.mark.parametrize("tz", [None, "", "Not/AZone", "../../etc/passwd", "x" * 500])
async def test_a_missing_or_unknown_zone_gives_utc_not_an_error(
    monkeypatch: pytest.MonkeyPatch, tz: str | None
) -> None:
    example = BY_SLUG["race-week-qatar"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now, tz=tz
    )

    assert response.status_code == 200
    assert response.json()["zone"] == "UTC"
    assert "UTC" in response.json()["meta"]


async def test_the_rows_are_read_once_a_minute_and_the_view_every_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = [1000.0]
    monkeypatch.setattr(briefing.rows_cache, "clock", lambda: clock[0])
    example = BY_SLUG["after-race-las-vegas"]
    db = FakeSupabase(example_tables(example))

    first = await _get(monkeypatch, db, example.now)
    reads = len(db.queries)
    clock[0] += 59
    # A day later on the race clock: the cached rows give the new view
    later = await _get(monkeypatch, db, example.now + timedelta(days=1))

    assert len(db.queries) == reads
    assert first.json()["view"] == "after_race"
    assert later.json()["view"] == "race_week"

    # Past the minute it's still served at once, and read again behind the answer
    clock[0] += 2
    behind: list[Callable[[], None]] = []
    monkeypatch.setattr(briefing.rows_cache, "_run", behind.append)
    await _get(monkeypatch, db, example.now)
    assert len(db.queries) == reads
    behind.pop()()
    assert len(db.queries) == 2 * reads
    await _get(monkeypatch, db, example.now)
    assert not behind

    # Past the day nobody gets it: the request waits for new rows
    monkeypatch.setattr(briefing.rows_cache, "_run", lambda work: work())
    clock[0] += briefing.KEEP_SECONDS
    await _get(monkeypatch, db, example.now)
    assert len(db.queries) == 3 * reads


async def test_old_rows_are_never_the_answer_while_a_result_is_due(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = [1000.0]
    monkeypatch.setattr(briefing.rows_cache, "clock", lambda: clock[0])
    due = BY_SLUG["results-soon-las-vegas"]
    waiting = FakeSupabase(example_tables(due))
    first = await _get(monkeypatch, waiting, due.now)
    assert first.json()["phase"] == "results_soon"

    # It comes in, and the next visitor has it
    done = BY_SLUG["after-race-las-vegas"]
    waiting.tables = example_tables(done)
    clock[0] += 3600
    reads = len(waiting.queries)
    second = await _get(monkeypatch, waiting, due.now)
    assert second.json()["view"] == "after_race"
    assert len(waiting.queries) == 2 * reads


async def test_an_old_title_fight_never_sits_under_corrected_points(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = [1000.0]
    for cache in (briefing.rows_cache, briefing.title_fight_cache):
        monkeypatch.setattr(cache, "clock", lambda: clock[0])
    # The rows are read again behind the answer
    monkeypatch.setattr(briefing.rows_cache, "_run", lambda work: work())
    example = BY_SLUG["off-season-2026"]
    db = FakeSupabase(example_tables(example))
    first = (await _get(monkeypatch, db, example.now)).json()["picture"]["drivers"]
    assert first

    # The leader loses a point after the season: the same round, a new total
    last = max(r["round"] for r in db.tables["standings"] if r["season"] == 2026)
    db.tables["standings"] = [
        {**r, "points": r["points"] - 1}
        if (r["season"], r["round"], r["type"], r["position"])
        == (2026, last, "driver", 1)
        else r
        for r in db.tables["standings"]
    ]
    clock[0] += 3600
    await _get(monkeypatch, db, example.now)  # the old answer; new rows come behind it
    again = (await _get(monkeypatch, db, example.now)).json()["picture"]["drivers"]
    assert again[0]["points"][-1] == first[0]["points"][-1] - 1


async def test_a_title_fight_read_a_moment_ago_never_sits_under_other_points(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The fight is kept by its season and everyone's points, so new rows never wait
    out its minute. Only the rows' clock moves: it stays fresh."""
    clock = [1000.0]
    monkeypatch.setattr(briefing.rows_cache, "clock", lambda: clock[0])
    monkeypatch.setattr(briefing.rows_cache, "_run", lambda work: work())
    example = BY_SLUG["off-season-2026"]
    late = Example("late-abu-dhabi", datetime(2026, 12, 9, 13, tzinfo=UTC), 22)
    db = FakeSupabase(example_tables(late))
    first = (await _get(monkeypatch, db, late.now)).json()["picture"]["drivers"]
    assert {len(d["points"]) for d in first} == {22}

    # Abu Dhabi's result comes in late: a round more
    db.tables = example_tables(example)
    clock[0] += 61
    await _get(monkeypatch, db, late.now)  # the old answer; new rows come behind it
    second = (await _get(monkeypatch, db, late.now)).json()["picture"]["drivers"]
    assert {len(d["points"]) for d in second} == {23}

    # And then a correction in the same round
    db.tables["standings"] = [
        {**r, "points": r["points"] - 1}
        if (r["season"], r["round"], r["type"], r["position"])
        == (2026, 23, "driver", 1)
        else r
        for r in db.tables["standings"]
    ]
    clock[0] += 61
    await _get(monkeypatch, db, late.now)
    third = (await _get(monkeypatch, db, late.now)).json()["picture"]["drivers"]
    assert third[0]["points"][-1] == second[0]["points"][-1] - 1


async def test_an_old_title_fight_that_doesnt_add_up_is_read_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = [1000.0]
    monkeypatch.setattr(briefing.title_fight_cache, "clock", lambda: clock[0])
    monkeypatch.setattr(briefing.title_fight_cache, "_run", lambda work: work())
    example = BY_SLUG["off-season-2026"]
    db = FakeSupabase(example_tables(example))
    right = briefing.title_fight(db, 2026)
    first = right[0]
    wrong = [
        first.model_copy(update={"points": [*first.points[:-1], 1.0]}),
        *right[1:],
    ]
    read = [wrong]
    monkeypatch.setattr(briefing, "title_fight", lambda _db, _season: read[0])

    async def ends() -> list[float]:
        page = (await _get(monkeypatch, db, example.now)).json()
        return [d["points"][-1] for d in page["picture"]["drivers"]]

    assert await ends() == []  # read while the points were half in
    read[0] = right
    assert await ends() == []  # for its minute
    clock[0] += 61
    totals = [d.points[-1] for d in right]
    assert await ends() == totals

    # And one read behind a good old one that doesn't add up, or has nobody in it,
    # leaves it where it is
    for half in (wrong, []):
        read[0] = half
        clock[0] += 61
        assert [await ends() for _ in range(2)] == [totals, totals]


def _no_grid_place(tables: dict[str, list[dict]]) -> None:
    """The winner's row is there before his place on the grid is."""
    for result in tables["race_results"]:
        if result["race_id"] == 194 and result["position"] == 1:
            result["grid"] = None


def _no_results(tables: dict[str, list[dict]]) -> None:
    tables["race_results"] = []


def _no_races(tables: dict[str, list[dict]]) -> None:
    tables["races"] = []


@pytest.mark.parametrize("half", [_no_grid_place, _no_results, _no_races])
async def test_half_of_a_refresh_never_takes_a_good_answers_place(
    monkeypatch: pytest.MonkeyPatch, half: Callable[[dict[str, list[dict]]], None]
) -> None:
    clock = [1000.0]
    monkeypatch.setattr(briefing.rows_cache, "clock", lambda: clock[0])
    monkeypatch.setattr(briefing.rows_cache, "_run", lambda work: work())
    example = BY_SLUG["after-race-las-vegas"]
    db = FakeSupabase(example_tables(example))
    whole = await _get(monkeypatch, db, example.now)
    assert whole.status_code == 200

    half(db.tables)
    clock[0] += 61
    for _ in range(2):
        assert (await _get(monkeypatch, db, example.now)).json() == whole.json()


async def test_old_rows_that_break_the_page_in_any_way_are_read_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = [1000.0]
    monkeypatch.setattr(briefing.rows_cache, "clock", lambda: clock[0])
    example = BY_SLUG["after-race-las-vegas"]
    db = FakeSupabase(example_tables(example))
    # A race without its round: a KeyError, not the ValueError of half a refresh
    briefing.rows_cache.get("rows", lambda: Rows(races=({"season": 2026},)))
    with pytest.raises(KeyError):
        await _get(monkeypatch, db, example.now)

    clock[0] += 61
    assert (await _get(monkeypatch, db, example.now)).status_code == 200


async def test_old_rows_that_cant_make_a_page_are_read_again_before_a_503(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = [1000.0]
    monkeypatch.setattr(briefing.rows_cache, "clock", lambda: clock[0])
    example = BY_SLUG["after-race-las-vegas"]
    half = example_tables(example)
    for result in half["race_results"]:
        if result["race_id"] == 194 and result["position"] == 1:
            result["grid"] = None
    assert (await _get(monkeypatch, FakeSupabase(half), example.now)).status_code == 503

    clock[0] += 3600
    whole = FakeSupabase(example_tables(example))
    assert (await _get(monkeypatch, whole, example.now)).status_code == 200


class _Clocked:
    """A cache on a clock and a queue the test runs itself."""

    def __init__(self) -> None:
        self.now = 0.0
        self.behind: list[Callable[[], None]] = []
        self.cache: briefing.Cache[str, int] = briefing.Cache(
            60, clock=lambda: self.now, keep=600
        )
        self.cache.get("a", lambda: 1)
        self.now = 61
        self.cache._run = self.behind.append


def test_an_old_value_is_read_again_once_however_many_ask() -> None:
    old = _Clocked()
    assert [old.cache.get("a", lambda: 2) for _ in range(3)] == [1, 1, 1]
    assert len(old.behind) == 1
    old.behind.pop()()
    assert old.cache.get("a", lambda: 3) == 2


def test_an_old_value_stays_when_reading_it_again_fails(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def down() -> int:
        raise RuntimeError("the database is down")

    old = _Clocked()
    assert old.cache.get("a", down) == 1
    old.behind.pop()()
    assert "couldn't be read" in caplog.text
    # And the next request tries again
    assert old.cache.get("a", lambda: 2) == 1
    old.behind.pop()()
    assert old.cache.get("a", lambda: 3) == 2


def test_whoever_looked_before_it_was_read_again_doesnt_read_it_once_more() -> None:
    old = _Clocked()

    def meanwhile(value: int) -> bool:
        """Another visitor comes and goes while this one weighs the old value."""
        if not old.behind:
            old.cache.get("a", lambda: 2)
            old.behind[0]()
        return value == 1

    assert old.cache.get("a", lambda: 3, will_do=meanwhile) == 2
    assert len(old.behind) == 1


class _Waiting:
    """A cache with nothing in it, and visitors who wait for its first reading."""

    def __init__(self, visitors: int, end: Callable[[], int]) -> None:
        self.cache: briefing.Cache[str, int] = briefing.Cache(60, keep=600)
        self.go = threading.Event()
        self.reads = 0
        self.got: list[int | str] = []
        self._end = end
        self._visitors = [
            threading.Thread(target=self._ask, args=[self.load])
            for _ in range(visitors)
        ]
        for visitor in self._visitors:
            visitor.start()

    def load(self) -> int:
        self.reads += 1
        assert self.go.wait(5)
        return self._end()

    def _ask(self, load: Callable[[], int]) -> None:
        try:
            self.got.append(self.cache.get("a", load))
        except Exception as exc:
            self.got.append(type(exc).__name__)

    def all_wait(self) -> None:
        """Until every visitor is waiting for the one reading."""
        for _ in range(500):
            reading = self.cache._readings.get("a")
            if reading and len(reading._condition._waiters) == len(self._visitors):
                return
            time.sleep(0.01)
        raise AssertionError("they aren't all waiting")

    def all_have_theirs(self) -> list[int | str]:
        for visitor in self._visitors:
            visitor.join(5)
        return self.got


def test_those_who_have_to_wait_share_one_reading() -> None:
    waiting = _Waiting(4, lambda: 7)
    waiting.go.set()
    assert (waiting.all_have_theirs(), waiting.reads) == ([7, 7, 7, 7], 1)


def test_they_share_its_failure_too_and_the_next_one_reads_again() -> None:
    def down() -> int:
        raise ConnectionError("the database is down")

    waiting = _Waiting(4, down)
    waiting.all_wait()
    waiting.go.set()
    assert waiting.all_have_theirs() == ["ConnectionError"] * 4
    assert waiting.reads == 1
    assert waiting.cache.get("a", lambda: 2) == 2


@pytest.mark.parametrize("visitors", [1, 4])
def test_nobody_waits_long_for_a_slow_reading_and_nobody_starts_one_beside_it(
    monkeypatch: pytest.MonkeyPatch, visitors: int
) -> None:
    monkeypatch.setattr(briefing, "WAIT_SECONDS", 0.1)
    waiting = _Waiting(visitors, lambda: 1)
    assert waiting.all_have_theirs() == ["Unavailable"] * visitors
    with pytest.raises(briefing.Unavailable):
        waiting.cache.get("a", waiting.load)
    assert waiting.reads == 1
    # It goes on, and what it brings is the answer
    waiting.go.set()
    monkeypatch.setattr(briefing, "WAIT_SECONDS", 5)
    assert waiting.cache.get("a", lambda: 2) == 1


def test_a_value_that_was_slow_to_come_is_weighed_like_any_other() -> None:
    """A reading that took over a minute ends while a visitor weighs the value before
    it: what it brought is old too, and this visitor needs a new one."""
    old = _Clocked()

    def slow() -> int:
        old.now += 90
        return 2

    old.cache.get("a", slow)
    old.cache._run = lambda work: work()

    def will_do(value: int) -> bool:
        if value == 1:
            old.behind.pop()()
        return False

    assert old.cache.get("a", lambda: 3, will_do=will_do) == 3


def _never(work: Callable[[], None]) -> None:
    """A reading that hangs."""


def _full(work: Callable[[], None]) -> None:
    raise RuntimeError("can't start new thread")


@pytest.mark.parametrize("run", [_never, _full])
async def test_data_that_cant_be_had_in_time_is_a_503(
    monkeypatch: pytest.MonkeyPatch, run: Callable[[Callable[[], None]], None]
) -> None:
    monkeypatch.setattr(briefing, "WAIT_SECONDS", 0)
    monkeypatch.setattr(briefing.rows_cache, "_run", run)
    example = BY_SLUG["after-race-las-vegas"]
    db = FakeSupabase(example_tables(example))
    assert (await _get(monkeypatch, db, example.now)).status_code == 503


def test_a_reading_that_isnt_sound_leaves_the_old_value_and_is_tried_again() -> None:
    old = _Clocked()
    for unsound in (-1, -2):
        assert old.cache.get("a", lambda n=unsound: n, sound=lambda n: n > 0) == 1
        old.behind.pop()()
    assert old.cache.get("a", lambda: 2, sound=lambda n: n > 0) == 1
    old.behind.pop()()
    assert old.cache.get("a", lambda: 3) == 2


def test_a_read_begun_before_a_clear_doesnt_bring_its_value_back() -> None:
    old = _Clocked()
    old.cache.get("a", lambda: 2)
    old.cache.clear()
    old.behind.pop()()
    old.cache._run = lambda work: work()
    assert old.cache.get("a", lambda: 3) == 3


def test_an_old_value_is_still_the_answer_when_no_thread_can_start(
    caplog: pytest.LogCaptureFixture,
) -> None:
    old = _Clocked()
    works, old.cache._run = old.cache._run, _full
    assert old.cache.get("a", lambda: 2) == 1
    assert "no thread" in caplog.text
    # Without an old one there's none to give, and nobody is held up over it
    with pytest.raises(briefing.Unavailable):
        old.cache.get("b", lambda: 5)
    old.cache._run = works
    assert old.cache.get("a", lambda: 2) == 1
    old.behind.pop()()
    assert old.cache.get("a", lambda: 3) == 2


def test_reading_again_happens_on_a_thread_of_its_own() -> None:
    clock = [0.0]
    cache: briefing.Cache[str, str] = briefing.Cache(
        60, clock=lambda: clock[0], keep=600
    )
    cache.get("a", lambda: "old")
    clock[0] = 61
    go, done = threading.Event(), threading.Event()
    where: list[str] = []

    def load() -> str:
        assert go.wait(5)
        where.append(threading.current_thread().name)
        done.set()
        return "new"

    # The answer is there while its next one is still being read
    assert cache.get("a", load) == "old"
    go.set()
    assert done.wait(5)
    assert where == ["briefing-reload"]


def test_a_first_read_that_fails_is_the_callers_to_handle() -> None:
    def down() -> int:
        raise ValueError("no rows")

    cache: briefing.Cache[str, int] = briefing.Cache(60, keep=600)
    with pytest.raises(ValueError, match="no rows"):
        cache.get("a", down)
    assert cache.get("a", lambda: 1) == 1


async def test_a_podium_without_its_grid_slots_is_a_503_not_a_wrong_page(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    example = BY_SLUG["after-race-las-vegas"]
    rows = example_tables(example)
    for result in rows["race_results"]:
        if result["race_id"] == 194 and result["position"] == 1:
            result["grid"] = None

    response = await _get(monkeypatch, FakeSupabase(rows), example.now)

    assert response.status_code == 503
    assert response.json() == {"detail": "The briefing isn't available right now"}


@pytest.mark.parametrize("slug", [e.slug for e in EXAMPLES])
def test_the_e2e_fixtures_match_the_examples(slug: str) -> None:
    example = BY_SLUG[slug]
    expected = fixture_text(example)
    for path in fixture_paths(example):
        assert path.is_file(), f"run scripts/write_briefing_fixtures.py ({path.name})"
        assert path.read_text(encoding="utf-8") == expected, (
            f"{path.name} is stale: run scripts/write_briefing_fixtures.py"
        )
    # The homepage's tables at the same moment, so they agree with the lines
    standings = standings_path(example)
    assert standings.read_text(encoding="utf-8") == standings_text(example), (
        f"standings/{standings.name} is stale: run scripts/write_briefing_fixtures.py"
    )


def test_a_race_whose_results_are_late_still_counts_for_the_title() -> None:
    # Abu Dhabi without results 3 days after its start: the view moves on to the
    # off-season, but the race is still left to run for the title maths
    late = Example("late-abu-dhabi", datetime(2026, 12, 9, 13, tzinfo=UTC), 22)
    db = FakeSupabase(example_tables(late))
    moment = assemble(load_rows(db), late.now)
    assert moment.choice.view is View.OFF_SEASON
    assert moment.snapshot.after_round == 22
    assert [r.round for r in moment.snapshot.remaining] == [23]


async def test_the_off_season_says_final_only_when_no_race_is_left(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    late = Example("late-abu-dhabi", datetime(2026, 12, 9, 13, tzinfo=UTC), 22)
    response = await _get(monkeypatch, FakeSupabase(example_tables(late)), late.now)
    assert response.json()["meta"] == "Standings after round 22 of 23"

    briefing.clear_caches()  # another database: drop the cached rows
    done = BY_SLUG["off-season-2026"]
    response = await _get(monkeypatch, FakeSupabase(example_tables(done)), done.now)
    assert response.json()["meta"] == "Final standings after round 23 of 23"


async def test_a_session_under_way_is_live(monkeypatch: pytest.MonkeyPatch) -> None:
    # Half an hour into Qatar's qualifying
    quali = Example("qatar-quali", datetime(2026, 11, 28, 18, 30, tzinfo=UTC), 21)
    response = await _get(monkeypatch, FakeSupabase(example_tables(quali)), quali.now)

    assert response.status_code == 200
    body = response.json()
    assert (body["view"], body["phase"]) == ("race_week", "countdown")
    states = {s["name"]: s["state"] for s in body["picture"]["sessions"]}
    assert states["qualifying"] == "live"
    assert states["race"] == "next"


async def test_the_race_under_way_is_its_own_phase(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Half an hour into Qatar's race
    race = Example("qatar-race", datetime(2026, 11, 29, 16, 30, tzinfo=UTC), 21)
    response = await _get(monkeypatch, FakeSupabase(example_tables(race)), race.now)

    assert response.status_code == 200
    body = response.json()
    assert (body["view"], body["phase"]) == ("race_week", "under_way")
    assert body["picture"]["sessions"][-1]["state"] == "live"


# ── What the page needs beyond the lines ──


async def test_race_week_names_the_circuit_for_its_drawing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    example = BY_SLUG["race-week-qatar"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    assert response.json()["picture"]["circuit"] == "Lusail International Circuit"


async def test_each_face_carries_its_drivers_team_for_the_tile_colour(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    example = BY_SLUG["race-week-qatar"]
    rows = example_tables(example)
    response = await _get(monkeypatch, FakeSupabase(rows), example.now)

    faces = {
        f["code"]: f["teamId"]
        for line in response.json()["lines"]
        for f in line["drivers"]
    }
    assert faces["ANT"] == "mercedes"
    assert faces["VER"] == "red_bull"
    assert all(faces.values())


@pytest.mark.parametrize(
    "slug",
    [
        "race-week-abu-dhabi",
        "after-race-abu-dhabi",
        "off-season-2026",
        # Before 2027's first result: the page shows 2026's final table
        "race-week-australia-2027",
    ],
)
async def test_every_driver_in_the_table_gets_a_face(
    monkeypatch: pytest.MonkeyPatch, slug: str
) -> None:
    # The homepage's tables show each row's photo, not only the drivers a line
    # names (live race week on Dec 2 showed ANT's and VER's alone)
    example = BY_SLUG[slug]
    rows = example_tables(example)
    response = await _get(monkeypatch, FakeSupabase(rows), example.now)

    body = response.json()
    faces = body["faces"]
    codes = [f["code"] for f in faces]
    named = {f["code"] for line in body["lines"] for f in line["drivers"]}
    assert len(codes) == len(set(codes)) >= 20
    assert set(codes[:5]) - named, "a driver no line names still gets his face"
    # The shipped 2026 photo links file has every one of the examples' top 5
    assert all(f["headshotUrl"] for f in faces[:5])


@pytest.mark.parametrize("slug", ["race-week-abu-dhabi", "race-week-australia-2027"])
async def test_the_faces_follow_the_table_the_page_shows(
    monkeypatch: pytest.MonkeyPatch, slug: str
) -> None:
    example = BY_SLUG[slug]
    db = FakeSupabase(example_tables(example))
    response = await _get(monkeypatch, db, example.now)

    faces = [f["code"] for f in response.json()["faces"]]
    moment = assemble(load_rows(db), example.now)
    if moment.snapshot.standings:
        assert faces == [d.code for d in moment.snapshot.standings]
    else:
        # Last season's final table, in its order
        last = max(
            s["round"]
            for s in db.tables["standings"]
            if s["season"] == moment.snapshot.season - 1 and s["type"] == "driver"
        )
        final = sorted(
            (
                s
                for s in db.tables["standings"]
                if s["season"] == moment.snapshot.season - 1
                and s["type"] == "driver"
                and s["round"] == last
            ),
            key=lambda s: s["position"],
        )
        drivers = {d["id"]: d for d in db.tables["drivers"]}
        assert faces == [drivers[s["entity_id"]]["code"] for s in final]


async def test_after_a_race_the_faces_take_the_podiums_teams(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Abu Dhabi: the champion's TITLE face is on the podium (P2), so the test
    # reads the podium's team (a podium climber no longer gets a line)
    example = BY_SLUG["after-race-abu-dhabi"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    body = response.json()
    team_of = {p["code"]: p["teamId"] for p in body["picture"]["podium"]}
    faces = [f for line in body["lines"] for f in line["drivers"]]
    assert any(f["code"] in team_of for f in faces)
    assert all(f["teamId"] == team_of.get(f["code"], f["teamId"]) for f in faces)
    assert all(f["teamId"] for f in faces)


async def test_the_title_fight_gives_each_drivers_code_for_its_end_label(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    example = BY_SLUG["off-season-2026"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    drivers = response.json()["picture"]["drivers"]
    assert drivers[0]["code"] == "ANT"
    assert all(d["code"] for d in drivers)


async def test_the_title_fight_gives_each_drivers_full_name_for_the_final_table(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The off-season's final table shows the code over the full name, as the
    # standings do in the other views
    example = BY_SLUG["off-season-2026"]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now
    )

    drivers = response.json()["picture"]["drivers"]
    assert drivers[0]["name"] == "Andrea Kimi Antonelli"
    assert drivers[1]["name"] == "Max Verstappen"
    assert all(d["name"] for d in drivers)


async def test_the_title_fight_gives_each_drivers_wins_podiums_and_pole_starts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The champion's hero shows his season in numbers its sentence doesn't
    # say: wins from the standings, podiums and starts from pole (grid 1) from
    # the season's Grand Prix results
    example = BY_SLUG["off-season-2026"]
    rows = example_tables(example)
    response = await _get(monkeypatch, FakeSupabase(rows), example.now)

    ref_of = {d["id"]: d["ref"] for d in rows["drivers"]}
    season = {r["id"] for r in rows["races"] if r["season"] == 2026}
    results = [x for x in rows["race_results"] if x["race_id"] in season]
    wins = {
        ref_of[s["entity_id"]]: s["wins"]
        for s in rows["standings"]
        if s["type"] == "driver" and s["round"] == 23
    }
    drivers = response.json()["picture"]["drivers"]
    assert drivers[0]["wins"] == 10
    for d in drivers:
        ref = d["driverRef"]
        assert d["wins"] == wins[ref]
        assert d["podiums"] == sum(
            ref_of[x["driver_id"]] == ref and x["position"] in (1, 2, 3)
            for x in results
        )
        assert d["poles"] == sum(
            ref_of[x["driver_id"]] == ref and x["grid"] == 1 for x in results
        )
    assert drivers[0]["podiums"] > drivers[0]["wins"]


# A finished race keeps the day it ran at its circuit, as the races list, race
# and driver pages show it (app/race_days.py): Las Vegas's Saturday night race
# is a Sunday in UTC and in Tokyo, and Qatar's evening race is a Monday in Tokyo
@pytest.mark.parametrize(
    ("slug", "tz", "race_day"),
    [
        ("after-race-las-vegas", "Asia/Tokyo", "Sat 21 Nov"),
        ("after-race-las-vegas", None, "Sat 21 Nov"),
        ("after-race-las-vegas", "America/Los_Angeles", "Sat 21 Nov"),
        ("after-race-qatar", "Asia/Tokyo", "Sun 29 Nov"),
        ("after-race-qatar", "Pacific/Auckland", "Sun 29 Nov"),
    ],
)
async def test_a_finished_race_gives_the_day_it_ran_at_its_circuit(
    monkeypatch: pytest.MonkeyPatch, slug: str, tz: str | None, race_day: str
) -> None:
    example = BY_SLUG[slug]
    response = await _get(
        monkeypatch, FakeSupabase(example_tables(example)), example.now, tz=tz
    )

    assert response.json()["meta"].endswith(f" · {race_day}")


def test_a_circuit_without_a_known_zone_gives_the_utc_day() -> None:
    vegas = RaceInfo(
        season=2026,
        round=21,
        name="Las Vegas Grand Prix",
        start=datetime(2026, 11, 22, 4, tzinfo=UTC),
        circuit_ref="vegas",
    )

    assert circuit_day(vegas) == "Sat 21 Nov"
    # A circuit not yet in CIRCUIT_ZONES shows the UTC day, as its pages do
    assert circuit_day(replace(vegas, circuit_ref="")) == "Sun 22 Nov"
    assert circuit_day(replace(vegas, circuit_ref="new_street_track")) == "Sun 22 Nov"
