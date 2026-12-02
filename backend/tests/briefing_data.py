"""The briefing's nine examples from docs/briefs/001-briefing-homepage.md, as
database rows, for the route tests and the e2e briefing fixtures.

Real, from the e2e fixtures (frontend/e2e/fixtures/api): the 2026 calendar,
rounds 19 to 21's full results and the standings after round 21.

Made up here, to fill in what those fixtures don't hold:
- rounds 1 to 18: results for the points chart fixture's five drivers only,
  their points from its round-by-round sums, each place from its points and
  each grid slot the same as the place; plus Leclerc third in round 1, so
  Melbourne's 2026 podium is whole for 2027's race week;
- the 2026 Qatar and Abu Dhabi results, and the standings after each;
- the standings after round 20 (round 21's results taken off);
- 2025's races in Las Vegas, Qatar and Abu Dhabi: podiums and pole sitters;
- 2027's calendar: 2026's a year on (364 days, so the same weekdays), with no
  results yet.

``scripts/write_briefing_fixtures.py`` writes each example's page into the e2e
fixtures; test_briefing_route.py fails when they drift.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from functools import cache
from pathlib import Path
from typing import Any

from app.api.routes.briefing import title_fight
from app.briefing.page import BriefingPage, briefing_page
from app.briefing.snapshot import assemble, load_rows
from app.schedule import RoundSchedule, load_schedule
from tests.fake_supabase import FakeSupabase

FIXTURE_DIR = (
    Path(__file__).resolve().parents[2] / "frontend" / "e2e" / "fixtures" / "api"
)
ZONE = "America/Los_Angeles"


@dataclass(frozen=True)
class Example:
    slug: str  # the fixture's file name
    now: datetime
    through: int  # the 2026 rounds with results
    next_season: bool = False  # 2027's calendar is in


def _utc(*parts: int) -> datetime:
    return datetime(*parts, tzinfo=UTC)


EXAMPLES = (
    Example("after-race-las-vegas", _utc(2026, 11, 24, 19), 21),
    Example("race-week-qatar", _utc(2026, 11, 25, 19), 21),
    Example("results-soon-las-vegas", _utc(2026, 11, 24, 19), 20),
    Example("after-race-qatar", _utc(2026, 11, 29, 20), 22),
    Example("race-week-abu-dhabi", _utc(2026, 12, 2, 16), 22),
    Example("after-race-abu-dhabi", _utc(2026, 12, 6, 18), 23),
    Example("off-season-2026", _utc(2026, 12, 9, 13), 23),
    Example("off-season-2027-calendar-in", _utc(2027, 2, 20, 4), 23, True),
    Example("race-week-australia-2027", _utc(2027, 2, 22, 4), 23, True),
)
BY_SLUG = {example.slug: example for example in EXAMPLES}
# What the fixture API answers for /api/v1/briefing
DEFAULT = "off-season-2026"


@cache
def _fixture_text(name: str) -> str:
    return (FIXTURE_DIR / name).read_text(encoding="utf-8")


def _fixture(name: str) -> Any:
    """A fresh copy each time, so no caller can change another's."""
    return json.loads(_fixture_text(name))


# Rounds with a race details fixture: its race id
_RACE_FILES = {19: 192, 20: 193, 21: 194, 22: 195, 23: 1388}
# Rounds whose results come from a race details fixture. Qatar's is the real
# result, saved from production on Dec 2, 2026 (races-195.json is the race
# before it ran, which the race page's tests use)
_RESULT_FILES = {
    19: "races-192.json",
    20: "races-193.json",
    21: "races-194.json",
    22: "races-195-run.json",
}
_POINTS = (25, 18, 15, 12, 10, 8, 6, 4, 2, 1)
_PLACE = {points: place for place, points in enumerate(_POINTS, start=1)}

# The made-up round's race distance (Yas Marina)
_LAPS = {23: 58}

# Made up: Abu Dhabi's P1 to P10 by driver code, with each one's grid slot
_INVENTED = {
    23: (
        ("VER", 1),
        ("ANT", 3),
        ("LEC", 2),
        ("NOR", 4),
        ("RUS", 5),
        ("HAM", 7),
        ("PIA", 6),
        ("HAD", 8),
        ("GAS", 9),
        ("LAW", 10),
    ),
}


@dataclass(frozen=True)
class _LastYear:
    race_id: int
    round: int
    name: str
    start: str  # "2025-11-23 04:00:00" (UTC)
    like: int  # the 2026 round at the same circuit
    podium: str  # "VER 2 RUS 4 ANT 17": code and grid slot, P1 to P3
    pole: str | None = None  # the pole sitter, when he isn't on the podium


# Made up: 2025's last three races, at 2026's round 21 to 23 circuits
_LAST_YEAR = (
    _LastYear(
        3001,
        22,
        "Las Vegas Grand Prix",
        "2025-11-23 04:00:00",
        21,
        "VER 2 RUS 4 ANT 17",
        "NOR",
    ),
    _LastYear(
        3002, 23, "Qatar Grand Prix", "2025-11-30 16:00:00", 22, "VER 3 PIA 1 SAI 7"
    ),
    _LastYear(
        3003, 24, "Abu Dhabi Grand Prix", "2025-12-07 13:00:00", 23, "VER 1 PIA 3 NOR 2"
    ),
)
_NEXT_SEASON_IDS = 5000  # 2027's race ids: 2026's plus this


class _Data:
    """The fixtures' people and places, indexed."""

    def __init__(self) -> None:
        standings = _fixture("standings-2026.json")
        self.driver_standings = standings["driver_standings"]
        self.team_standings = standings["constructor_standings"]
        self.calendar = _fixture("seasons-2026-races.json")
        self.driver_id = {
            d["driver_code"]: d["driver_id"] for d in self.driver_standings
        }
        self.driver_by_ref = {
            d["driver_ref"]: d["driver_id"] for d in self.driver_standings
        }
        self.team_id = {
            c["constructor_ref"]: c["constructor_id"] for c in self.team_standings
        }
        self.team_of = {
            d["driver_id"]: self.team_id[d["constructor_ref"]]
            for d in self.driver_standings
        }
        self.teams = {
            c["constructor_id"]: {"ref": c["constructor_ref"], "name": c["name"]}
            for c in self.team_standings
        }
        self.race_id = {r["round"]: r["id"] for r in self.calendar}

    def circuit_id(self, rnd: int) -> int:
        race_id = _RACE_FILES.get(rnd)
        if race_id is None:
            return 900 + rnd  # made up: the fixtures give no id
        return _fixture(f"races-{race_id}.json")["circuit"]["id"]

    def result(
        self,
        race_id: int,
        n: int,
        driver_id: int,
        position: int | None,
        grid: int,
        points: float,
        position_text: str | None = None,
        laps: int | None = None,
        status: str | None = None,
    ) -> dict:
        team_id = self.team_of[driver_id]
        return {
            "id": race_id * 100 + n,
            "race_id": race_id,
            "driver_id": driver_id,
            "constructor_id": team_id,
            "position": position,
            # A classified finish unless the race's own text says otherwise
            "position_text": position_text
            if position_text is not None
            else (str(position) if position is not None else None),
            "grid": grid,
            "laps": laps,
            # A finish unless the race's own status says otherwise
            "status": status
            if status is not None
            else ("Finished" if position is not None else None),
            "points": float(points),
            # The nested team the points chart's query selects
            "constructors": dict(self.teams[team_id]),
        }


# Each 2026 round's circuit ref, which the calendar fixture leaves out
_CIRCUIT_REFS = {w.round: w.circuit_ref for w in load_schedule(2026)}


def _races(data: _Data, next_season: bool) -> tuple[list[dict], list[dict]]:
    races, circuits = [], {}
    for r in data.calendar:
        cid = data.circuit_id(r["round"])
        circuits[cid] = {
            "id": cid,
            "ref": _CIRCUIT_REFS[r["round"]],
            "name": r["circuit"]["name"],
            "location": r["circuit"]["location"],
        }
        row = {
            "id": r["id"],
            "season": 2026,
            "round": r["round"],
            "name": r["name"],
            "date": r["date"],
            "time": r["time"],
            "circuit_id": cid,
        }
        races.append(row)
        if next_season:
            day = date.fromisoformat(r["date"]) + timedelta(days=364)
            races.append(
                {
                    **row,
                    "id": r["id"] + _NEXT_SEASON_IDS,
                    "season": 2027,
                    "date": day.isoformat(),
                }
            )
    for race in _LAST_YEAR:
        day_text, clock = race.start.split()
        races.append(
            {
                "id": race.race_id,
                "season": 2025,
                "round": race.round,
                "name": race.name,
                "date": day_text,
                "time": clock,
                "circuit_id": data.circuit_id(race.like),
            }
        )
    return races, list(circuits.values())


def _results(data: _Data, through: int) -> list[dict]:
    rows: list[dict] = []
    # Rounds 1 to 18: the points chart's five, from its running totals
    for slot, driver in enumerate(_fixture("standings-2026-progression.json")):
        did = data.driver_by_ref[driver["driver_ref"]]
        before = 0.0
        for rnd, total in zip(driver["rounds"], driver["points"], strict=True):
            gained, before = total - before, total
            if rnd > min(18, through):
                break
            # No points: a place after the top ten, one per driver
            place = _PLACE.get(int(gained), 11 + slot)
            rows.append(data.result(data.race_id[rnd], slot, did, place, place, gained))
    rows.append(data.result(data.race_id[1], 9, data.driver_id["LEC"], 3, 3, 15))
    # Rounds 19 to 22: the race details fixtures
    for rnd in range(19, min(22, through) + 1):
        race = _fixture(_RESULT_FILES[rnd])
        for n, x in enumerate(race["results"]):
            rows.append(
                {
                    **data.result(
                        race["id"],
                        n,
                        x["driver"]["id"],
                        x["position"],
                        x["grid"],
                        x["points"],
                        x["position_text"],
                        x["laps"],
                        x["status"],
                    ),
                    "constructor_id": x["constructor"]["id"],
                    "constructors": {
                        "ref": x["constructor"]["ref"],
                        "name": x["constructor"]["name"],
                    },
                }
            )
    # Round 23: made up
    for rnd in range(23, through + 1):
        for n, (code, grid) in enumerate(_INVENTED[rnd]):
            did = data.driver_id[code]
            rows.append(
                data.result(
                    data.race_id[rnd], n, did, n + 1, grid, _POINTS[n], laps=_LAPS[rnd]
                )
            )
    # 2025: podiums and pole sitters
    for race in _LAST_YEAR:
        words = race.podium.split()
        for n in range(3):
            did = data.driver_id[words[2 * n]]
            grid = int(words[2 * n + 1])
            rows.append(data.result(race.race_id, n, did, n + 1, grid, _POINTS[n]))
        if race.pole is not None:
            # Disqualified after starting from pole
            pole = data.driver_id[race.pole]
            rows.append(data.result(race.race_id, 3, pole, None, 1, 0))
    return rows


def _standings(data: _Data, results: list[dict], through: int) -> list[dict]:
    """The 2026 standings after every round up to ``through``, as the
    every-round fill stores them (seed_database.py --standings-every-round).

    Real after round 21, from the fixture. Each earlier round is the next
    one's table less that round's results, so the season's sprint points all
    sit in round 1: the title fight ends on the real totals, sprints in."""
    drivers = {d["driver_id"]: [d["points"], d["wins"]] for d in data.driver_standings}
    teams = {c["constructor_id"]: [c["points"], c["wins"]] for c in data.team_standings}
    # The fixture is after round 21: take Las Vegas off, or add the made-up ones
    if through == 20:
        moves = [
            (x["driver"]["id"], x["constructor"]["id"], x["points"], x["position"], -1)
            for x in _fixture("races-194.json")["results"]
        ]
    else:
        round_of = {v: k for k, v in data.race_id.items()}
        moves = [
            (x["driver_id"], x["constructor_id"], x["points"], x["position"], 1)
            for x in results
            if 21 < round_of.get(x["race_id"], 0) <= through
        ]
    for did, cid, points, position, sign in moves:
        for table, key in ((drivers, did), (teams, cid)):
            table[key][0] += sign * points
            table[key][1] += sign * (position == 1)

    round_of = {v: k for k, v in data.race_id.items()}
    rows = []
    for rnd in range(through, 0, -1):
        for kind, table in (("driver", drivers), ("constructor", teams)):
            # Python's sort is stable, so the fixture's order breaks ties
            order = sorted(table, key=lambda key, table=table: -table[key][0])
            for place, key in enumerate(order, start=1):
                points, wins = table[key]
                rows.append(
                    {
                        "id": len(rows) + 1,
                        "season": 2026,
                        "round": rnd,
                        "type": kind,
                        "entity_id": key,
                        "position": place,
                        "points": float(points),
                        "wins": int(wins),
                    }
                )
        # The table after the round before: this round's results taken off
        for x in results:
            if round_of.get(x["race_id"]) != rnd:
                continue
            for table, key in ((drivers, x["driver_id"]), (teams, x["constructor_id"])):
                if key in table:
                    table[key][0] -= x["points"]
                    table[key][1] -= x["position"] == 1
    return rows


def tables(example: Example) -> dict[str, list[dict]]:
    """The database for one example."""
    data = _Data()
    races, circuits = _races(data, example.next_season)
    results = _results(data, example.through)
    return {
        "races": races,
        "circuits": circuits,
        "race_results": results,
        "standings": _standings(data, results, example.through),
        "drivers": [
            {
                "id": d["driver_id"],
                "ref": d["driver_ref"],
                "code": d["driver_code"],
                "forename": d["forename"],
                "surname": d["surname"],
            }
            for d in data.driver_standings
        ],
        "constructors": [{"id": cid, **team} for cid, team in data.teams.items()],
    }


def _schedule(season: int) -> list[RoundSchedule]:
    """The shipped 2026 session times only: a later season's file, once a
    refresh writes it, mustn't change the made-up 2027 weekends."""
    return load_schedule(season) if season == 2026 else []


def page(
    example: Example, headshot: Callable[[str], str | None] = lambda _code: None
) -> BriefingPage:
    """The example's page as the e2e fixtures hold it: Los Angeles times and,
    by default, no photo links (the fixture server serves no images)."""
    db = FakeSupabase(tables(example))
    moment = assemble(load_rows(db, _schedule), example.now)
    return briefing_page(
        moment, example.now, ZONE, headshot, lambda season: title_fight(db, season)
    )


def fixture_text(example: Example) -> str:
    body = page(example).model_dump(mode="json", by_alias=True)
    return json.dumps(body, indent=2, ensure_ascii=False) + "\n"


def standings_body(example: Example) -> dict:
    """GET /api/v1/standings/2026 at the example's moment: its database's
    latest stored round, in the API's shape (the base fixture's rows, with each
    one's place, points and wins), so the homepage's tables agree with its
    lines in every e2e view."""
    rows = tables(example)["standings"]
    latest = max(r["round"] for r in rows if r["season"] == 2026)
    now = {
        (r["type"], r["entity_id"]): r
        for r in rows
        if r["season"] == 2026 and r["round"] == latest
    }
    base = _fixture("standings-2026.json")

    def table(kind: str, entries: list[dict], key: str) -> list[dict]:
        out = []
        for entry in entries:
            row = now[(kind, entry[key])]
            out.append(
                {
                    **entry,
                    "position": row["position"],
                    "points": row["points"],
                    "wins": row["wins"],
                }
            )
        return sorted(out, key=lambda e: e["position"])

    return {
        **base,
        "round": latest,
        "driver_standings": table("driver", base["driver_standings"], "driver_id"),
        "constructor_standings": table(
            "constructor", base["constructor_standings"], "constructor_id"
        ),
    }


def standings_text(example: Example) -> str:
    return json.dumps(standings_body(example), indent=2, ensure_ascii=False) + "\n"


def standings_path(example: Example) -> Path:
    return FIXTURE_DIR / "briefing" / "standings" / f"{example.slug}.json"


def fixture_paths(example: Example) -> list[Path]:
    paths = [FIXTURE_DIR / "briefing" / f"{example.slug}.json"]
    if example.slug == DEFAULT:
        paths.append(FIXTURE_DIR / "briefing.json")
    return paths


def write_fixtures() -> list[Path]:
    """Write every example's fixture; returns the files written."""
    (FIXTURE_DIR / "briefing" / "standings").mkdir(parents=True, exist_ok=True)
    written = []
    for example in EXAMPLES:
        text = fixture_text(example)
        for path in fixture_paths(example):
            path.write_text(text, encoding="utf-8")
            written.append(path)
        path = standings_path(example)
        path.write_text(standings_text(example), encoding="utf-8")
        written.append(path)
    return written
