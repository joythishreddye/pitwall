"""The published replay files: every 2026 race with a result
has a good replay file, every 2026 circuit an outline drawn its real way round, and the
check script catches a bad file."""

import copy
import importlib.util
import json
import shutil
import sys
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.replay.build import DIRECTION, order_at_lap, screen_area
from app.replay.check import outline_problems, replay_problems
from app.replay.digest import load_race_laps
from app.schedule import load_schedule

ROOT = Path(__file__).resolve().parents[2]
SHIPPED = ROOT / "frontend" / "public" / "replays"
SEASON = SHIPPED / "2026"


def _json(path: Path) -> Any:
    return json.loads(path.read_text())


def _script():
    """scripts/check_replays.py, which isn't a package, loaded by path."""
    if "check_replays" in sys.modules:
        return sys.modules["check_replays"]
    path = Path(__file__).resolve().parents[1] / "scripts" / "check_replays.py"
    spec = importlib.util.spec_from_file_location("check_replays", path)
    module = importlib.util.module_from_spec(spec)
    sys.modules["check_replays"] = module
    spec.loader.exec_module(module)
    return module


# ── The shipped 2026 files ───────────────────────────────────────────────────


@pytest.mark.parametrize("season", sorted(p.name for p in SHIPPED.glob("20*")))
def test_every_shipped_season_passes_the_check_script(season: str) -> None:
    assert _script().check(str(SHIPPED), int(season)) == []


# The races where the source's own numbers disagree: its lap times put a car in another
# place than it lists, or miss a car's race time by more than a penalty
UNEXPLAINED: dict[tuple[int, int], dict[str, Any]] = {
    (2018, 15): {"unevenLaps": {"VET": 0.039, "ALO": -0.01}},
    # Gasly and Hartley are 0.125 s apart on lap 32, as one of them comes in
    (2018, 18): {"placesOff": 2, "unevenLaps": {"PER": 0.14}},
    (2019, 1): {"unevenLaps": {"LEC": -0.027}},
    (2019, 3): {"unevenLaps": {"VET": 0.03}},
    # Their race time is the winner's plus the gap to the car ahead of them
    (2020, 17): {"unevenLaps": {"OCO": -89.718, "STR": -101.069}},
    (2021, 3): {"unevenLaps": {"ALO": -63.0}},  # his race time lost 1:03
    (2021, 6): {"unevenLaps": {"LAT": 1.0}},
    # Räikkönen's lap 69 is another car's, and he crashed with no race time to mend it
    (2021, 9): {"placesOff": 2},
}


def test_every_shipped_lap_makes_the_race_times_and_places() -> None:
    found = {}
    for path in sorted(SHIPPED.glob("20*/[0-9][0-9].json")):
        checks = _json(path)["checks"]
        left = {k: checks[k] for k in ("placesOff", "unevenLaps") if k in checks}
        if left:
            found[int(path.parent.name), int(path.stem)] = left
    assert found == UNEXPLAINED


def test_leclerc_at_bahrain_in_2018_stays_where_the_source_places_him() -> None:
    # Six cars there have the next one's fastest lap; his put him 9th for 20 laps
    replay = _json(SHIPPED / "2018" / "02.json")
    assert [x["code"] for x in replay["checks"]["estimatedLaps"]] == (
        ["PER", "LEC", "STR", "HAR", "GRO", "SIR"]
    )
    places = {
        lap: [code for code, _ in order_at_lap(replay["drivers"], lap)].index("LEC") + 1
        for lap in (35, 36, 45, 56)
    }
    assert places == {35: 18, 36: 16, 45: 15, 56: 14}
    # Pérez and Hartley lost four places each to penalties after the race
    assert [(c["code"], c["crossed"]) for c in replay["resultChanges"]] == [
        ("PER", 12),
        ("HAR", 13),
    ]


def test_an_estimated_lap_is_one_of_a_car_that_never_led_nor_came_second() -> None:
    # Their gaps are unknown from it on, so a leader's would leave every car without one
    races = [_json(p) for p in sorted(SHIPPED.glob("20*/[0-9][0-9].json"))]
    found = [
        (r, r["checks"]["estimatedLaps"])
        for r in races
        if "estimatedLaps" in r["checks"]
    ]
    assert [(r["season"], r["round"]) for r, _ in found] == [(2018, 2)]
    for replay, laps in found:
        codes = [x["code"] for x in laps]
        assert len(set(codes)) == len(codes)  # one lap a car
        race = load_race_laps(replay["season"], replay["round"])
        assert race is not None
        front = {x.code for x in race.leaders} | {d.code for d in race.drivers[:2]}
        assert not front & set(codes)


def test_vettel_leads_the_two_laps_at_austin_in_2022_that_he_led() -> None:
    # The source wrote Magnussen's lap 35 over his, which gave Hamilton one of them
    race = load_race_laps(2022, 19)
    assert race is not None
    assert ("VET", 39, 40) in [(x.code, x.first, x.last) for x in race.leaders]


def test_every_raced_2026_round_has_a_replay_file() -> None:
    index = _json(SEASON / "index.json")
    files = sorted(int(p.stem) for p in SEASON.glob("[0-9][0-9].json"))
    assert index["rounds"] == files
    assert files == list(range(1, 24))


def test_every_2026_circuit_has_an_outline() -> None:
    calendar = {r.circuit_ref for r in load_schedule(2026)}
    outlines = {p.stem for p in (SEASON / "outlines").glob("*.json")}
    assert calendar <= outlines
    assert set(_json(SEASON / "index.json")["outlines"]) == outlines


OUTLINES = sorted((SEASON / "outlines").glob("*.json"))
REPLAYS = sorted(SEASON.glob("[0-9][0-9].json"))


@pytest.mark.parametrize("path", OUTLINES, ids=[p.stem for p in OUTLINES])
def test_each_outline_runs_its_real_way_round_from_a_start_inside_it(
    path: Path,
) -> None:
    body = _json(path)
    points = body["points"]
    real = DIRECTION[path.stem]
    if real != "figure of eight":
        drawn = "clockwise" if screen_area(points) > 0 else "anticlockwise"
        assert drawn == real
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    start = points[0]
    assert min(xs) <= start[0] <= max(xs) and min(ys) <= start[1] <= max(ys)


@pytest.mark.parametrize("path", REPLAYS, ids=[p.stem for p in REPLAYS])
def test_each_replay_file_uses_its_circuits_outline(path: Path) -> None:
    replay = _json(path)
    outline = _json(SEASON / "outlines" / f"{replay['circuitId']}.json")
    assert replay["track"] == outline["points"]


@pytest.mark.parametrize(
    ("round_", "kind"),
    [(6, "red"), (12, "red"), (13, "red"), (19, "red"), (13, "vsc"), (13, "resume")],
)
def test_the_shipped_files_hold_2026s_stoppages(round_: int, kind: str) -> None:
    rc = _json(SEASON / f"{round_:02d}.json")["rc"]
    assert kind in [e["kind"] for e in rc]


def test_the_files_stay_small() -> None:
    total = sum(p.stat().st_size for p in SEASON.rglob("*.json"))
    assert total < 1_000_000
    assert max(p.stat().st_size for p in SEASON.glob("[0-9][0-9].json")) < 40_000


# ── The shape checks catch bad files ─────────────────────────────────────────


@pytest.fixture(scope="module")
def good() -> dict[str, Any]:
    return _json(SEASON / "20.json")


def _bad(good: dict[str, Any], change) -> list[str]:
    r = copy.deepcopy(good)
    change(r)
    return replay_problems(r)


def test_a_good_file_has_no_problems(good: dict[str, Any]) -> None:
    assert replay_problems(good) == []


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        (lambda r: r.pop("race"), "race missing"),
        (lambda r: r.update(date="8 Nov 2026"), "date must be YYYY-MM-DD"),
        (lambda r: r.update(lightsOutUtc="2026-11-08 17:03"), "lightsOutUtc"),
        (lambda r: r.update(sources="Jolpica"), "CC BY-NC-SA 4.0"),
        (lambda r: r["drivers"].reverse(), "official order"),
        (lambda r: r["drivers"][0].update(laps=70), "the winner must have completed"),
        (lambda r: r["drivers"][1]["laptimes"].pop(), "70 lap times for 71 laps"),
        (lambda r: r["drivers"][0]["stints"].append([1, 2, "X", 0]), "stints must be"),
        (lambda r: r["drivers"][0]["stops"].append({"dur": 22.0}), "stops must be"),
        (
            lambda r: r["rc"].append({"t": 1.0, "kind": "party", "msg": ""}),
            "known kind",
        ),
        (lambda r: r["rc"].reverse(), "rc must be in time order"),
        (lambda r: r.update(track=[[x, 1000 - y] for x, y in r["track"]]), "mirrored"),
        (lambda r: r.update(track=[[0, 0], [2000, 0], [0, 5]]), "inside 0..1000"),
        (lambda r: r.update(weather=[[1, 2]]), "weather must be"),
    ],
)
def test_a_bad_file_is_caught(good: dict[str, Any], change, problem: str) -> None:
    problems = _bad(good, change)
    assert any(problem in p for p in problems), problems


def test_a_bad_outline_file_is_caught() -> None:
    body = _json(SEASON / "outlines" / "vegas.json")
    assert outline_problems(body, "vegas") == []
    assert outline_problems(body, "monaco")  # the wrong circuit
    no_source = dict(body, **{"from": None})
    assert any("from must say" in p for p in outline_problems(no_source, "vegas"))


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        (lambda r: r.pop("track"), "track"),
        (lambda r: r.update(track=[]), "track"),
        (lambda r: r.update(weather=[[1, float("nan"), 20.0, 0]]), "weather must be"),
        (lambda r: r["drivers"][0].update(raceTime="1:32:00"), "raceTime"),
        (lambda r: r["checks"].update(lightsOutFrom="scheduled"), "cars' timing"),
        (lambda r: r.update(resultChanges=[{"code": "LEC"}]), "resultChanges"),
        (lambda r: r["rc"].append({"t": 1e9, "kind": "penalty", "msg": ""}), "penalty"),
    ],
)
def test_a_file_the_page_couldnt_draw_is_caught(
    good: dict[str, Any], change, problem: str
) -> None:
    problems = _bad(good, change)
    assert any(problem in p for p in problems), problems


# ── The check script ─────────────────────────────────────────────────────────


def _copy(tmp_path: Path) -> Path:
    base = tmp_path / "replays"
    shutil.copytree(SEASON, base / "2026")
    return base


def test_the_script_reports_a_missing_file_and_exits_1(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    base = _copy(tmp_path)
    (base / "2026" / "05.json").rename(tmp_path / "moved.json")
    assert _script().main([str(base), "2026"]) == 1
    assert "2026/05.json" in capsys.readouterr().out


def test_the_script_reports_a_circuit_without_an_outline(tmp_path: Path) -> None:
    base = _copy(tmp_path)
    ix = _json(base / "2026" / "index.json")
    ix["outlines"].remove("losail")
    (base / "2026" / "index.json").write_text(json.dumps(ix))
    assert any("no outline for losail" in p for p in _script().check(str(base), 2026))


def test_a_season_under_way_needs_outlines_only_for_the_races_it_has(
    tmp_path: Path,
) -> None:
    base = _copy(tmp_path)
    index = {"season": 2026, "rounds": [1], "outlines": ["albert_park"]}
    (base / "2026" / "index.json").write_text(json.dumps(index))
    assert _script().check(str(base), 2026) == []


def test_the_script_reads_the_site_over_https() -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        rel = request.url.path.removeprefix("/replays/")
        p = SHIPPED / rel
        return (
            httpx.Response(200, content=p.read_bytes())
            if p.exists()
            else httpx.Response(404)
        )

    client = httpx.Client(transport=httpx.MockTransport(answer))
    assert _script().check("https://pitwall.example/replays", 2026, client) == []


def test_the_script_reports_a_404_from_the_site() -> None:
    client = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(404)))
    problems = _script().check("https://pitwall.example/replays", 2026, client)
    assert len(problems) == 1 and problems[0].startswith("index.json")


def test_the_script_refuses_a_plain_http_address() -> None:
    with pytest.raises(SystemExit):
        _script().check("http://pitwall.example/replays", 2026)


def _rewrite(path: Path, change) -> None:
    body = _json(path)
    change(body)
    path.write_text(json.dumps(body))


@pytest.mark.parametrize(
    ("name", "change", "problem"),
    [
        (
            "20.json",
            lambda r: r.update(pitLoss={"secs": float("nan"), "stops": 1}),
            "NaN",
        ),
        ("20.json", lambda r: r.update(extra=float("inf")), "Infinity"),
        ("20.json", lambda r: r.update(circuitId="monza"), "interlagos"),
        ("20.json", lambda r: r["track"].pop(), "isn't the outline"),
        ("index.json", lambda r: r["outlines"].append("../../x"), "circuit ids"),
    ],
)
def test_the_script_reports_a_file_at_odds_with_the_rest(
    tmp_path: Path, name: str, change, problem: str
) -> None:
    base = _copy(tmp_path)
    _rewrite(base / "2026" / name, change)
    problems = _script().check(str(base), 2026)
    assert any(problem in p for p in problems), problems


def test_the_script_reports_a_file_that_isnt_an_object(tmp_path: Path) -> None:
    base = _copy(tmp_path)
    (base / "2026" / "20.json").write_text("[]")
    assert "2026/20.json: the file isn't an object" in _script().check(str(base), 2026)


def test_the_script_says_how_to_run_it(capsys: pytest.CaptureFixture[str]) -> None:
    assert _script().main([]) == 2
    assert "Usage" in capsys.readouterr().out
