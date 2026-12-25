"""The downloader of the race page's raw data (scripts/fetch_race_laps.py), against
made-up answers: nothing here goes to the network."""

from __future__ import annotations

import fcntl
import importlib.util
import json
from datetime import date
from pathlib import Path
from typing import Any

import httpx
import pytest

_SPEC = importlib.util.spec_from_file_location(
    "fetch_race_laps",
    Path(__file__).resolve().parents[1] / "scripts" / "fetch_race_laps.py",
)
assert _SPEC and _SPEC.loader
fetch = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(fetch)

RACE = {"season": "2027", "round": "1", "raceName": "Made-up GP", "date": "2027-03-14"}
SESSION = {
    "session_key": 9,
    "session_name": "Race",
    "date_start": "2027-03-14T04:00:00+00:00",
}


def _timings(*drivers: str) -> list[dict[str, str]]:
    return [{"driverId": d, "position": "1", "time": "1:20.000"} for d in drivers]


class Sites:
    """Jolpica and OpenF1 with one race on them. ``empty`` tables answer with
    nothing, the way each site says so, files named in ``gone`` answer 404, a file
    named in ``short`` gets less than its whole table, ``fail`` lists the status of
    each next answer, and ``paging`` replaces what Jolpica says of its pages."""

    def __init__(
        self,
        empty: tuple[str, ...] = (),
        fail: tuple[int, ...] = (),
        short: str = "",
        paging: dict[str, str] | None = None,
        gone: tuple[str, ...] = (),
    ) -> None:
        self.empty, self.fail = set(empty), list(fail)
        self.short, self.paging, self.gone = short, paging or {}, gone
        self.asked: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.asked.append(str(request.url))
        if self.fail and (status := self.fail.pop(0)) != 200:
            return httpx.Response(status)
        path, q = request.url.path, request.url.params
        if request.url.host == "api.openf1.org":
            table = path.split("/")[-1]
            if f"openf1-{table}" in self.gone:
                return httpx.Response(404, json={"detail": "Not Found"})
            rows = self._openf1(table, q)
            if not rows:  # what OpenF1 says of a table with no rows (Dec 25, 2026)
                return httpx.Response(404, json={"detail": "No results found."})
            whole = self.short != f"openf1-{table}"
            return httpx.Response(200, json=rows if whole else rows[:-1])
        if f"jolpica-{path.rstrip('/').split('/')[-1]}" in self.gone:
            return httpx.Response(404, json={"detail": "Not found."})
        offset = int(q.get("offset", 0))
        return httpx.Response(200, json=self._jolpica(path, offset))

    def _openf1(self, table: str, q: httpx.QueryParams) -> list[dict[str, Any]]:
        if table in self.empty:
            return []
        if table == "sessions":
            return [SESSION]
        if table == "laps":
            starts = [f"2027-03-14T04:0{n}:00.500000+00:00" for n in range(5)]
            return [
                {
                    "driver_number": 12,
                    "lap_number": n + 1,
                    "date_start": start,
                    "lap_duration": 80 - n,
                    "is_pit_out_lap": n == 2,
                }
                for n, start in enumerate(starts)
            ]
        if table == "location":
            return [{"x": 1, "y": 2, "z": 3}, {"x": 4, "y": 5, "z": 6}]
        return [{"table": table, "session_key": int(q["session_key"])}]

    def _jolpica(self, path: str, offset: int) -> dict[str, Any]:
        table = path.rstrip("/").split("/")[-1]
        race: dict[str, Any] = dict(RACE)
        total = 1
        if table == "results":
            race["Results"] = [{"number": "12", "position": "1"}]
        elif table == "pitstops":
            race["PitStops"] = [{"driverId": "a", "lap": "2"}]
        elif table == "laps":  # 102 timings, and lap 2 runs on to the second page
            total = 102
            first = [
                {"number": "1", "Timings": _timings(*(f"car-{n}" for n in range(98)))},
                {"number": "2", "Timings": _timings("a", "b")},
            ]
            second = [{"number": "2", "Timings": _timings("c", "d")}]
            race["Laps"] = second if offset else first
        cut = offset > 0 and self.short == f"jolpica-{table}"
        return {
            "MRData": {
                "limit": "100",
                "total": "0" if table in self.empty else str(total),
                **self.paging,
                "RaceTable": {"Races": [] if cut or table in self.empty else [race]},
            }
        }


def _run(
    sites: Sites, cache: Path, *more: str, today: date = date(2027, 3, 15)
) -> tuple[int, list[float]]:
    waits: list[float] = []
    client = httpx.Client(transport=httpx.MockTransport(sites))
    code = fetch.main(
        ["--season", "2027", "--cache", str(cache), *more],
        client,
        waits.append,
        today,
    )
    return code, waits


def _saved(cache: Path, name: str) -> Any:
    return json.loads((cache / "2027" / "01" / f"{name}.json").read_text())


def test_a_race_is_saved_the_way_the_builder_reads_it(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    code, _ = _run(Sites(), tmp_path)
    assert code == 0
    assert "01 Made-up GP: all of it" in capsys.readouterr().out
    assert _saved(tmp_path, "jolpica-results")["Results"][0]["number"] == "12"
    [laps] = _saved(tmp_path, "jolpica-laps")
    assert [len(lap["Timings"]) for lap in laps["Laps"]] == [98, 4]
    for table in ("stints", "race_control", "weather"):
        assert _saved(tmp_path, f"openf1-{table}") == [
            {"table": table, "session_key": 9}
        ]
    sessions = json.loads((tmp_path / "2027" / "openf1-sessions-race.json").read_text())
    assert sessions == [SESSION]


def test_the_circuit_comes_from_the_winners_quickest_clean_lap(tmp_path: Path) -> None:
    sites = Sites()
    _run(sites, tmp_path)
    # Lap 5 is the quickest but nothing says when it ended, and lap 3 left the pits
    lap = _saved(tmp_path, "openf1-location-lap")
    assert lap == {
        "lap_number": 4,
        "driver_number": "12",
        "points": [{"x": 1, "y": 2}, {"x": 4, "y": 5}],
    }
    asked = httpx.URL(next(u for u in sites.asked if "/location" in u)).params
    assert asked["date>"] == "2027-03-14T04:03:00.500000"
    assert asked["date<"] == "2027-03-14T04:04:00.500000"


def test_a_second_run_asks_only_for_what_it_lacks(tmp_path: Path) -> None:
    _run(Sites(empty=("weather",)), tmp_path)
    assert not (tmp_path / "2027" / "01" / "openf1-weather.json").exists()
    sites = Sites()
    _run(sites, tmp_path)
    tables = [httpx.URL(u).path.rstrip("/").split("/")[-1] for u in sites.asked]
    assert tables == ["sessions", "races", "weather"]
    sites = Sites()
    _run(sites, tmp_path, "--again")
    assert any("/results/" in u for u in sites.asked)


def test_an_empty_answer_never_replaces_a_full_file(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    long_after = date(2027, 6, 1)
    _run(Sites(), tmp_path, today=long_after)
    _run(Sites(empty=("stints",)), tmp_path, "--again", today=long_after)
    assert _saved(tmp_path, "openf1-stints") == [{"table": "stints", "session_key": 9}]
    assert "no " not in capsys.readouterr().out


def test_an_empty_list_of_sessions_keeps_the_one_it_has(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _run(Sites(), tmp_path)
    _run(Sites(empty=("sessions",)), tmp_path)
    sessions = json.loads((tmp_path / "2027" / "openf1-sessions-race.json").read_text())
    assert sessions == [SESSION]
    assert "no OpenF1 session" not in capsys.readouterr().out


def test_a_shorter_answer_never_replaces_a_fuller_file(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _run(Sites(), tmp_path)
    capsys.readouterr()
    before = _saved(tmp_path, "openf1-laps")
    _run(Sites(short="openf1-laps"), tmp_path, "--again")
    assert _saved(tmp_path, "openf1-laps") == before
    assert "all of it, with the fuller openf1-laps it had" in capsys.readouterr().out


def test_a_shorter_list_of_sessions_keeps_the_one_it_has(tmp_path: Path) -> None:
    listed = tmp_path / "2027" / "openf1-sessions-race.json"
    listed.parent.mkdir()
    both = [SESSION, {**SESSION, "session_key": 10, "date_start": "2027-03-21T17:00"}]
    listed.write_text(json.dumps(both))
    _run(Sites(), tmp_path)
    assert json.loads(listed.read_text()) == both


def test_a_table_that_gives_fewer_rows_than_it_says_is_never_saved(
    tmp_path: Path,
) -> None:
    with pytest.raises(RuntimeError, match="gave 100 of 102 rows"):
        _run(Sites(short="jolpica-laps"), tmp_path)
    assert not (tmp_path / "2027" / "01" / "jolpica-laps.json").exists()


@pytest.mark.parametrize("paging", [{"limit": "0"}, {"total": "900000"}])
def test_pages_that_would_never_end_stop_the_run(
    tmp_path: Path, paging: dict[str, str]
) -> None:
    sites = Sites(paging=paging)
    with pytest.raises(RuntimeError, match="not a race's table"):
        _run(sites, tmp_path)
    assert len(sites.asked) == 3  # the sessions, the calendar and one page


def test_a_table_cut_off_part_way_is_never_saved(tmp_path: Path) -> None:
    # The sessions, the calendar, the result and the laps' first page answer
    sites = Sites(fail=(200, 200, 200, 200, 404))
    with pytest.raises(RuntimeError, match="stopped at 100"):
        _run(sites, tmp_path)
    assert not (tmp_path / "2027" / "01" / "jolpica-laps.json").exists()


def test_a_settled_race_says_what_it_never_got(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _run(Sites(empty=("location",)), tmp_path, today=date(2027, 6, 1))
    assert "01 Made-up GP: no openf1-location-lap\n" in capsys.readouterr().out
    assert _saved(tmp_path, "openf1-location-lap") == {}


@pytest.mark.parametrize(
    ("name", "table"),
    [
        ("jolpica-laps", "jolpica-laps"),
        ("jolpica-pitstops", "jolpica-pitstops"),
        ("openf1-weather", "openf1-weather"),
        ("openf1-location-lap", "openf1-location"),
    ],
)
def test_a_table_a_site_doesnt_have_is_asked_for_again(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], name: str, table: str
) -> None:
    # The race is settled, so a table with no rows would be kept empty for good
    long_after = date(2027, 6, 1)
    _run(Sites(gone=(table,)), tmp_path, today=long_after)
    assert f"01 Made-up GP: no {name} yet\n" in capsys.readouterr().out
    assert not (tmp_path / "2027" / "01" / f"{name}.json").exists()
    _run(Sites(), tmp_path, today=long_after)
    assert "01 Made-up GP: all of it\n" in capsys.readouterr().out
    assert _saved(tmp_path, name)


def test_a_race_says_apart_what_it_never_had_and_what_may_come(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    sites = Sites(empty=("pitstops", "stints"), gone=("openf1-weather",))
    _run(sites, tmp_path, today=date(2027, 6, 1))
    said = "no jolpica-pitstops, openf1-stints and no openf1-weather yet\n"
    assert f"01 Made-up GP: {said}" in capsys.readouterr().out


def test_a_second_run_at_once_stops_and_asks_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    sites = Sites()
    with (tmp_path / ".lock").open("w") as other:
        fcntl.flock(other, fcntl.LOCK_EX)
        code, _ = _run(sites, tmp_path)
    assert code == 1
    assert "another run is filling" in capsys.readouterr().out
    assert sites.asked == []
    assert not (tmp_path / "2027").exists()
    # Once the other run has ended, whichever way it did, the next one goes on
    assert _run(sites, tmp_path)[0] == 0


def test_nothing_half_written_is_left(tmp_path: Path) -> None:
    _run(Sites(), tmp_path)
    assert not list(tmp_path.rglob("*.part"))


def test_a_race_with_no_result_leaves_no_files(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    code, _ = _run(Sites(empty=("results",)), tmp_path)
    assert code == 0
    assert "no result yet" in capsys.readouterr().out
    assert not (tmp_path / "2027" / "01").exists()


@pytest.mark.parametrize(("days", "kept"), [(1, False), (10, True)])
def test_a_table_still_empty_is_kept_empty_only_once_the_race_is_settled(
    tmp_path: Path, days: int, kept: bool
) -> None:
    client = httpx.Client(transport=httpx.MockTransport(Sites(empty=("pitstops",))))
    source = fetch.Source(client, lambda _: None)
    today = date.fromisoformat(RACE["date"]).replace(day=14 + days)
    said = fetch.fetch_round(source, 2027, 1, tmp_path, [SESSION], today=today)
    assert (tmp_path / "jolpica-pitstops.json").exists() is kept
    kept_empty = "no jolpica-pitstops"
    assert said == (kept_empty if kept else "its result, but no pitstops yet")


@pytest.mark.parametrize(
    ("empty", "said"),
    [((), "lap times and stops"), (("pitstops",), "no jolpica-pitstops")],
)
def test_a_season_before_openf1_says_what_jolpica_gave(
    tmp_path: Path, empty: tuple[str, ...], said: str
) -> None:
    client = httpx.Client(transport=httpx.MockTransport(Sites(empty=empty)))
    source = fetch.Source(client, lambda _: None)
    long_after = date(2027, 6, 1)
    has = fetch.fetch_round(source, 2021, 1, tmp_path, [], today=long_after)
    assert has == said


def test_calls_to_a_host_are_spaced_and_a_refusal_waits(tmp_path: Path) -> None:
    code, waits = _run(Sites(fail=(429, 503)), tmp_path)
    assert code == 0
    assert waits[0] == 30  # after the 429, then longer after the 503
    assert 60 in waits
    # Every other wait is what's left of a host's gap
    assert all(0 < w <= 7.5 for w in waits if w not in (30, 60))
    assert sum(w > 7 for w in waits) >= 4  # Jolpica's own calls, one after the other


def test_openf1_closed_for_a_session_stops_the_run(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    code, _ = _run(Sites(fail=(401,)), tmp_path)
    assert code == 1
    assert "closed while a session runs" in capsys.readouterr().out


def test_a_round_the_season_doesnt_have_is_an_error(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    code, _ = _run(Sites(), tmp_path, "--rounds", "1", "30")
    assert code == 1
    assert "2027 has no round 30" in capsys.readouterr().out
