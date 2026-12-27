"""Standings router — driver and constructor championship standings."""

import logging
import threading
import time
from collections import Counter, defaultdict
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from supabase import Client

from app.db.supabase import fetch_all, get_supabase
from app.race_status import DISQUALIFIED, did_not_start
from app.schedule import PAST_SCHEDULES, load_schedule

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/standings", tags=["standings"])


# ---------------------------------------------------------------------------
# Dependency
# ---------------------------------------------------------------------------


def get_db() -> Client:
    """Return the Supabase singleton client."""
    return get_supabase()


DB = Annotated[Client, Depends(get_db)]


# ---------------------------------------------------------------------------
# Response models
# ---------------------------------------------------------------------------


class DriverStandingEntry(BaseModel):
    position: int
    points: float
    wins: int
    driver_id: int
    driver_ref: str
    driver_code: str | None = None
    forename: str
    surname: str
    nationality: str | None = None
    constructor_name: str | None = None
    constructor_ref: str | None = None


class ConstructorStandingEntry(BaseModel):
    position: int
    points: float
    wins: int
    constructor_id: int
    constructor_ref: str
    name: str
    nationality: str | None = None


class StandingsResponse(BaseModel):
    season: int
    round: int
    driver_standings: list[DriverStandingEntry] | None = None
    constructor_standings: list[ConstructorStandingEntry] | None = None


class DriverPointsProgression(BaseModel):
    driver_ref: str
    surname: str
    constructor_ref: str
    rounds: list[int]
    points: list[float]


class ConstructorPointsProgression(BaseModel):
    constructor_ref: str
    name: str
    rounds: list[int]
    points: list[float]


class TeamFrom(BaseModel):
    ref: str
    from_round: int


class SeasonTableDriver(BaseModel):
    """One driver's season. The lists run beside ``SeasonTable.rounds``."""

    ref: str
    code: str | None = None
    forename: str
    surname: str
    position: int
    points: float
    wins: int
    # Who he drove for, each team from the first round he raced for it
    teams: list[TeamFrom]
    # Points and place after each round, sprints included; null before he's in the table
    after: list[float | None]
    places: list[int | None]
    # How each Grand Prix ended for him (_ended); null when he wasn't entered
    results: list[str | None]


class SeasonTableTeam(BaseModel):
    ref: str
    name: str
    position: int
    points: float
    wins: int
    after: list[float | None]


class SeasonTable(BaseModel):
    season: int
    rounds: list[int]
    # The rounds with a sprint: a driver can race it and not start the Grand Prix
    sprints: list[int] = []
    drivers: list[SeasonTableDriver]
    teams: list[SeasonTableTeam]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _kind_latest_round(db: Client, season: int, kind: str) -> int | None:
    result = (
        db.table("standings")
        .select("round")
        .eq("season", season)
        .eq("type", kind)
        .order("round", desc=True)
        .limit(1)
        .execute()
    )
    rows = result.data or []
    return rows[0]["round"] if rows else None


def _has_round(db: Client, season: int, kind: str, rnd: int) -> bool:
    result = (
        db.table("standings")
        .select("round")
        .eq("season", season)
        .eq("type", kind)
        .eq("round", rnd)
        .limit(1)
        .execute()
    )
    return bool(result.data)


def _latest_round(db: Client, season: int, kinds: tuple[str, ...]) -> int | None:
    """The round to answer for the asked kinds of standings.

    A refresh can store one kind's latest round while the other's fetch fails
    (that run exits 1). Asking for both then answers the lagging kind's latest
    round when the other kind has it too, so neither table comes back empty,
    though both are as old as the lagging one; otherwise the latest round of
    either, as before.
    """
    latest = {
        kind: rnd
        for kind in kinds
        if (rnd := _kind_latest_round(db, season, kind)) is not None
    }
    if not latest:
        return None
    lagging = min(latest, key=latest.__getitem__)
    behind = latest[lagging]
    if all(_has_round(db, season, kind, behind) for kind in latest):
        return behind
    return max(latest.values())


def _by_round(rows: list[dict], round_of: dict[int, int]) -> list[dict]:
    """Race result rows in round order, so the last one per driver is his latest.

    Args:
        rows:     race_results rows with their ``race_id``.
        round_of: Each of the season's race ids to its round.
    """
    return sorted(rows, key=lambda r: round_of.get(r["race_id"], 0))


def _fetch_driver_standings(
    db: Client, season: int, round_number: int
) -> list[DriverStandingEntry]:
    """Fetch driver standings for the given season/round, joined with driver data."""
    standings_result = (
        db.table("standings")
        .select("*")
        .eq("season", season)
        .eq("round", round_number)
        .eq("type", "driver")
        .order("position")
        .execute()
    )
    standing_rows = standings_result.data or []

    if not standing_rows:
        return []

    # Collect all driver ids to fetch in one query
    driver_ids = [row["entity_id"] for row in standing_rows]
    drivers_result = (
        db.table("drivers")
        .select("id, ref, code, forename, surname, nationality")
        .in_("id", driver_ids)
        .execute()
    )
    drivers_map: dict[int, dict] = {d["id"]: d for d in (drivers_result.data or [])}

    # For current constructor we look at race_results for this season's races
    # and grab the constructor name.
    season_race_ids_result = (
        db.table("races").select("id, round").eq("season", season).execute()
    )
    round_of = {r["id"]: r["round"] for r in (season_race_ids_result.data or [])}
    season_race_ids = list(round_of)

    constructors_result = (
        (
            db.table("race_results")
            .select("driver_id, race_id, constructors(name, ref)")
            .in_("driver_id", driver_ids)
            .in_("race_id", season_race_ids)
            .execute()
        )
        if season_race_ids
        else type("R", (), {"data": []})()
    )
    # Build maps: driver_id -> constructor name/ref, his latest round's team
    # (the read comes back in no set order, so sort it by round first)
    constructor_name_map: dict[int, str] = {}
    constructor_ref_map: dict[int, str] = {}
    for rr in _by_round(constructors_result.data or [], round_of):
        did = rr["driver_id"]
        c = rr.get("constructors")
        if c:
            if c.get("name"):
                constructor_name_map[did] = c["name"]
            if c.get("ref"):
                constructor_ref_map[did] = c["ref"]

    entries: list[DriverStandingEntry] = []
    for row in standing_rows:
        did = row["entity_id"]
        driver = drivers_map.get(did, {})
        entries.append(
            DriverStandingEntry(
                position=row["position"],
                points=float(row["points"]),
                wins=int(row.get("wins") or 0),
                driver_id=did,
                driver_ref=driver.get("ref", ""),
                driver_code=driver.get("code"),
                forename=driver.get("forename", ""),
                surname=driver.get("surname", ""),
                nationality=driver.get("nationality"),
                constructor_name=constructor_name_map.get(did),
                constructor_ref=constructor_ref_map.get(did),
            )
        )
    return entries


def _fetch_constructor_standings(
    db: Client, season: int, round_number: int
) -> list[ConstructorStandingEntry]:
    """Fetch constructor standings for the given season/round."""
    standings_result = (
        db.table("standings")
        .select("*")
        .eq("season", season)
        .eq("round", round_number)
        .eq("type", "constructor")
        .order("position")
        .execute()
    )
    standing_rows = standings_result.data or []

    if not standing_rows:
        return []

    constructor_ids = [row["entity_id"] for row in standing_rows]
    constructors_result = (
        db.table("constructors")
        .select("id, ref, name, nationality")
        .in_("id", constructor_ids)
        .execute()
    )
    constructors_map: dict[int, dict] = {
        c["id"]: c for c in (constructors_result.data or [])
    }

    entries: list[ConstructorStandingEntry] = []
    for row in standing_rows:
        cid = row["entity_id"]
        constructor = constructors_map.get(cid, {})
        entries.append(
            ConstructorStandingEntry(
                position=row["position"],
                points=float(row["points"]),
                wins=int(row.get("wins") or 0),
                constructor_id=cid,
                constructor_ref=constructor.get("ref", ""),
                name=constructor.get("name", ""),
                nationality=constructor.get("nationality"),
            )
        )
    return entries


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.get("/{year}", response_model=StandingsResponse)
def get_standings(
    year: int,
    db: DB,
    type: Annotated[str | None, Query(pattern="^(driver|constructor)$")] = None,
) -> StandingsResponse:
    """Return championship standings for the latest completed round of a season.

    Args:
        year: The F1 season year (e.g. 2024).
        db:   Injected Supabase client.
        type: Optional filter — ``"driver"`` or ``"constructor"``. When omitted
              both tables are returned.

    Raises:
        HTTPException: 404 when no standings data exists for the requested year.
    """
    kinds = (type,) if type else ("driver", "constructor")
    round_number = _latest_round(db, year, kinds)
    if round_number is None:
        raise HTTPException(
            status_code=404, detail=f"No standings data found for season {year}"
        )

    driver_standings: list[DriverStandingEntry] | None = None
    constructor_standings: list[ConstructorStandingEntry] | None = None

    if type is None or type == "driver":
        driver_standings = _fetch_driver_standings(db, year, round_number)

    if type is None or type == "constructor":
        constructor_standings = _fetch_constructor_standings(db, year, round_number)

    return StandingsResponse(
        season=year,
        round=round_number,
        driver_standings=driver_standings,
        constructor_standings=constructor_standings,
    )


def _driver_standings_by_round(
    db: Client, season: int
) -> tuple[dict[int, dict[int, tuple[float, int | None]]], dict[int, int]]:
    """The season's driver standings rows as {round: {driver_id: (points,
    position)}}, and each round's wins added up."""
    return _standings_by_round(db, season, "driver")


def _standings_by_round(
    db: Client, season: int, kind: str
) -> tuple[dict[int, dict[int, tuple[float, int | None]]], dict[int, int]]:
    """The season's standings rows of one kind ("driver" or "constructor") as
    {round: {entity_id: (points, position)}}, and each round's wins added up."""
    return _by_round_and_wins(_season_standings(db, season, kind))


def _season_standings(db: Client, season: int, kind: str) -> list[dict]:
    """Every row of a season's standings of one kind, after every round."""
    return fetch_all(
        lambda: db.table("standings")
        .select("id, entity_id, round, points, position, wins")
        .eq("type", kind)
        .eq("season", season)
        .order("id")
    )


def _by_round_and_wins(
    rows: list[dict],
) -> tuple[dict[int, dict[int, tuple[float, int | None]]], dict[int, int]]:
    by_round: dict[int, dict[int, tuple[float, int | None]]] = defaultdict(dict)
    wins: dict[int, int] = defaultdict(int)
    for row in rows:
        by_round[row["round"]][row["entity_id"]] = (
            float(row["points"] or 0),
            row["position"],
        )
        wins[row["round"]] += row.get("wins") or 0
    return by_round, wins


def _standings_hold_results(
    by_round: dict[int, dict[int, tuple[float, int | None]]],
    wins: dict[int, int],
    drivers_by_round: dict[int, set[int]],
) -> bool:
    """Whether every round with results has whole standings that include its
    Grand Prix.

    Jolpica's wins count Grand Prix wins only, so the standings after round N
    hold N wins once its Grand Prix is in. Standings stored between a sprint and
    its Grand Prix, and not fetched again since, are one short. Points can't
    tell: earlier sprint points can cover a missing Grand Prix.

    So the wins after round N must add up to the rounds up to N that have
    results (a Grand Prix cancelled after its sprint has none, nor a win).
    Wins can't show a missing driver who never won (a round stored short), so
    the standings after round N must also list every driver with a Grand Prix
    result in rounds 1 to N. They may list more (a sprint-only driver).

    Args:
        by_round: {round: {driver_id: (points, position)}} from the standings.
        wins: Each round's wins added up.
        drivers_by_round: {round: driver ids with a result in that round}, for
            every round with results.
    """
    seen: set[int] = set()
    for grands_prix, rnd in enumerate(sorted(drivers_by_round), start=1):
        seen |= drivers_by_round[rnd]
        if (
            rnd not in by_round
            or wins[rnd] < grands_prix
            or not seen <= by_round[rnd].keys()
        ):
            return False
    return True


@router.get("/{year}/progression", response_model=list[DriverPointsProgression])
def get_standings_progression(
    year: int,
    db: DB,
    top: Annotated[int, Query(ge=1, le=20)] = 5,
) -> list[DriverPointsProgression]:
    """Return round-by-round cumulative championship points for the top N drivers.

    When the standings table holds the standings after every round that has
    results (seed_database.py --standings-every-round), each including that
    round's Grand Prix, the points and the top N come from them, sprints
    included. Otherwise they're summed from race_results, which hold Grand Prix
    points only, so sprint points are missing.

    Args:
        year: The F1 season year (e.g. 2024).
        db:   Injected Supabase client.
        top:  Number of drivers to include (by total season points).
              Must be between 1 and 20, defaults to 5.
    """
    # Fetch race IDs for the season, then get all results for those races.
    season_races_result = (
        db.table("races")
        .select("id, round")
        .eq("season", year)
        .order("round")
        .execute()
    )
    season_races = season_races_result.data or []
    if not season_races:
        return []

    season_race_ids = [r["id"] for r in season_races]
    race_id_to_round: dict[int, int] = {r["id"]: r["round"] for r in season_races}

    race_results_data = (
        db.table("race_results")
        .select("driver_id, race_id, points")
        .in_("race_id", season_race_ids)
        .execute()
    )
    season_rows: list[dict] = race_results_data.data or []
    if not season_rows:
        return []

    drivers_by_round: dict[int, set[int]] = defaultdict(set)
    for r in season_rows:
        drivers_by_round[race_id_to_round[r["race_id"]]].add(r["driver_id"])
    rounds_with_results = sorted(drivers_by_round)
    by_round, wins = _driver_standings_by_round(db, year)
    # {driver_id: {round: points after that round}}
    totals_after: dict[int, dict[int, float]] = defaultdict(dict)
    if _standings_hold_results(by_round, wins, drivers_by_round):
        # The standings after each round include sprints. A round stored after
        # its sprint but before its results (a sprint Saturday) isn't charted.
        latest = by_round[rounds_with_results[-1]]
        top_driver_ids = sorted(
            latest,
            key=lambda d: (latest[d][1] is None, latest[d][1] or 0, -latest[d][0]),
        )[:top]
        for rnd in rounds_with_results:
            for did, (points, _) in by_round[rnd].items():
                totals_after[did][rnd] = points
    else:
        # Grand Prix points only: race_results hold no sprint results
        points_by_driver: dict[int, dict[int, float]] = defaultdict(
            lambda: defaultdict(float)
        )
        for row in season_rows:
            did = row["driver_id"]
            rnd = race_id_to_round[row["race_id"]]
            points_by_driver[did][rnd] += float(row.get("points") or 0)
        driver_totals = {
            did: sum(rounds.values()) for did, rounds in points_by_driver.items()
        }
        top_driver_ids = sorted(
            driver_totals, key=lambda d: driver_totals[d], reverse=True
        )[:top]
        for did, rounds in points_by_driver.items():
            running = 0.0
            for rnd in sorted(rounds):
                running += rounds[rnd]
                totals_after[did][rnd] = running

    if not top_driver_ids:
        return []

    # Fetch driver info (ref, surname).
    drivers_result = (
        db.table("drivers")
        .select("id, ref, surname")
        .in_("id", top_driver_ids)
        .execute()
    )
    drivers_map: dict[int, dict] = {
        int(d["id"]): d for d in (drivers_result.data or [])
    }

    # Fetch constructor ref for each driver (season-scoped, reuse season_race_ids).
    constructor_ref_map: dict[int, str] = {}
    if season_race_ids:
        constructor_result = (
            db.table("race_results")
            .select("driver_id, race_id, constructors(ref)")
            .in_("driver_id", top_driver_ids)
            .in_("race_id", season_race_ids)
            .execute()
        )
        # His latest round's team, as in the standings table
        for rr in _by_round(constructor_result.data or [], race_id_to_round):
            did = int(rr["driver_id"])
            c = rr.get("constructors")
            if c and c.get("ref"):
                constructor_ref_map[did] = c["ref"]

    # Build cumulative progression for each top driver.
    result: list[DriverPointsProgression] = []
    for driver_id in top_driver_ids:
        driver_info = drivers_map.get(driver_id, {})
        after = totals_after[driver_id]
        sorted_rounds = sorted(after)
        cumulative = [after[rnd] for rnd in sorted_rounds]

        result.append(
            DriverPointsProgression(
                driver_ref=driver_info.get("ref", ""),
                surname=driver_info.get("surname", ""),
                constructor_ref=constructor_ref_map.get(driver_id, ""),
                rounds=sorted_rounds,
                points=cumulative,
            )
        )

    return result


@router.get(
    "/{year}/constructor-progression",
    response_model=list[ConstructorPointsProgression],
)
def get_constructor_progression(
    year: int, db: DB
) -> list[ConstructorPointsProgression]:
    """Return round-by-round cumulative championship points for every team.

    The drivers' progression covers only its top drivers, so a team chart summed
    from it left out every team-mate outside them. Like that progression: when
    the constructor standings hold the standings after every round that has
    results, each including that round's Grand Prix, the points come from them,
    sprints included. Otherwise they're summed from race_results by each
    result's team, which hold Grand Prix points only: no sprints, and no points
    the FIA took off a team (Racing Point's 15 in 2020), so summed totals and
    their order can differ from the constructors' table.

    Teams are ordered by their latest position (or, summed, by points).

    Args:
        year: The F1 season year (e.g. 2024).
        db:   Injected Supabase client.
    """
    season_races = (
        db.table("races")
        .select("id, round")
        .eq("season", year)
        .order("round")
        .execute()
    ).data or []
    if not season_races:
        return []
    race_id_to_round: dict[int, int] = {r["id"]: r["round"] for r in season_races}

    season_rows = fetch_all(
        lambda: db.table("race_results")
        .select("id, constructor_id, race_id, points")
        .in_("race_id", list(race_id_to_round))
        .order("id")
    )
    teams_by_round: dict[int, set[int]] = defaultdict(set)
    for row in season_rows:
        if row.get("constructor_id") is not None:
            teams_by_round[race_id_to_round[row["race_id"]]].add(row["constructor_id"])
    rounds_with_results = sorted(teams_by_round)
    if not rounds_with_results:
        return []

    by_round, wins = _standings_by_round(db, year, "constructor")
    # {constructor_id: {round: points after that round}}
    totals_after: dict[int, dict[int, float]] = defaultdict(dict)
    if _standings_hold_results(by_round, wins, teams_by_round):
        latest = by_round[rounds_with_results[-1]]
        team_ids = sorted(
            latest,
            key=lambda c: (latest[c][1] is None, latest[c][1] or 0, -latest[c][0]),
        )
        for rnd in rounds_with_results:
            for cid, (points, _) in by_round[rnd].items():
                totals_after[cid][rnd] = points
    else:
        # Grand Prix points only: race_results hold no sprint results
        points_by_team: dict[int, dict[int, float]] = defaultdict(
            lambda: defaultdict(float)
        )
        for row in season_rows:
            cid = row.get("constructor_id")
            if cid is None:
                continue
            rnd = race_id_to_round[row["race_id"]]
            points_by_team[cid][rnd] += float(row.get("points") or 0)
        for cid, rounds in points_by_team.items():
            running = 0.0
            for rnd in sorted(rounds):
                running += rounds[rnd]
                totals_after[cid][rnd] = running
        team_ids = sorted(
            totals_after,
            key=lambda c: totals_after[c][max(totals_after[c])],
            reverse=True,
        )

    team_ids = [cid for cid in team_ids if totals_after.get(cid)]
    if not team_ids:
        return []
    teams = {
        int(t["id"]): t
        for t in (
            db.table("constructors")
            .select("id, ref, name")
            .in_("id", team_ids)
            .execute()
        ).data
        or []
    }

    result: list[ConstructorPointsProgression] = []
    for cid in team_ids:
        team = teams.get(cid, {})
        after = totals_after[cid]
        rounds = sorted(after)
        result.append(
            ConstructorPointsProgression(
                constructor_ref=team.get("ref", ""),
                name=team.get("name", ""),
                rounds=rounds,
                points=[after[rnd] for rnd in rounds],
            )
        )
    return result


# A season's table changes only after a race weekend's refresh, and one visit reads
# about 1,300 rows of a database with a monthly read limit
_SEASON_TABLE_SECONDS = 600.0
# One with nothing to show costs the same reads, and may have something soon
_EMPTY_TABLE_SECONDS = 60.0
# Each with the time it's kept until, and only for years Formula 1 can have, so asking
# for one number after another can't fill the memory
_season_tables: dict[int, tuple[float, SeasonTable]] = {}
_YEARS = range(1950, 2101)
# Whoever asks for a season while it's being read waits for that read. A few locks
# shared by every year, so an odd year asked for leaves nothing behind
_season_table_locks = tuple(threading.Lock() for _ in range(16))
# As long as the site waits for an answer. One that hangs would have everybody after it
# try in turn, each on a thread of the server's
_WAIT_SECONDS = 10.0


def _kept_table(year: int) -> SeasonTable | None:
    kept = _season_tables.get(year)
    return kept[1] if kept and time.monotonic() < kept[0] else None


@router.get("/{year}/table", response_model=SeasonTable)
def get_season_table(year: int, db: DB) -> SeasonTable:
    """Return a season's championship after every round, for every driver and team.

    Points and places are the official standings', sprints included. The table runs
    to the last round where both championships' standings are its results' own, so a
    round stored part-way (a sprint without its Grand Prix, one kind without the
    other, a new winner without his points) waits for a refresh that reads every round.
    A season with nothing to show has no rounds, and isn't an error.

    Args:
        year: The F1 season year (e.g. 2024).
        db:   Injected Supabase client.

    Raises:
        HTTPException: 503 when somebody else's read of the season has hung.
    """
    if year not in _YEARS:
        return SeasonTable(season=year, rounds=[], drivers=[], teams=[])
    if kept := _kept_table(year):
        return kept
    lock = _season_table_locks[year % len(_season_table_locks)]
    if not lock.acquire(timeout=_WAIT_SECONDS):
        raise HTTPException(status_code=503, detail="The database isn't answering")
    try:
        # Whoever had the lock before may have read it
        if kept := _kept_table(year):
            return kept
        table = _build_season_table(db, year)
        keep = _SEASON_TABLE_SECONDS if table.rounds else _EMPTY_TABLE_SECONDS
        _season_tables[year] = (time.monotonic() + keep, table)
        return table
    finally:
        lock.release()


def _ended(row: dict) -> str:
    """How a Grand Prix ended for a driver: his place ("1"), or a letter for none.

    R retired, D disqualified, N not classified, W didn't start, U not known: he has
    a result with no place in it, which isn't the same as no result. Jolpica's own
    text is close to it, but some of its disqualified drivers have a place (Spa
    2024's first car home reads "20"), and its W (withdrew) covers a car that
    stopped late in a race as well as one that never started.
    """
    text = row.get("position_text")
    if row.get("status") in DISQUALIFIED or text == "E":
        return "D"
    if did_not_start(row):
        return "W"
    return "R" if text == "W" else text or "U"


# What a sprint pays, from its winner down: three drivers in 2021, eight since. A season
# that pays otherwise has to be added here first, or its table stops at its first sprint
_SPRINT_2021 = [3, 2, 1]
_SPRINT = [8, 7, 6, 5, 4, 3, 2, 1]


def _a_sprint(paid: Iterable[float]) -> bool:
    """Whether these are a whole sprint's points, or none: fewer cars may finish it."""
    ranked = sorted(filter(None, paid), reverse=True)
    return ranked in (_SPRINT[: len(ranked)], _SPRINT_2021)


def _this_year() -> int:
    return datetime.now(UTC).year


def _settled_rounds(
    by_driver: dict[int, dict[int, tuple[float, int | None]]],
    by_team: dict[int, dict[int, tuple[float, int | None]]],
    raced: dict[int, dict[int, tuple[int | None, float]]],
    over: bool,
) -> list[int]:
    """The season's rounds, up to the first whose standings don't add up.

    What a weekend added to the drivers' standings is its Grand Prix's points, by the
    results, and a whole sprint's or none. What it added to the teams' is what their
    drivers took, less what the stewards took off one of them (Racing Point's 15 in
    2020). So standings stored before their Grand Prix, a race whose results went
    missing and a result changed since, whoever it moved, all stop the table until
    that round's standings are read again (seed_database.py --standings-every-round;
    without it, only the latest round's are). A refresh writes a race's results in one
    request, and each kind of standings after a round in another (jolpica_ingest.py):
    one of them can be missing or old here, and never half there.

    A Grand Prix that was never run has no results. Its round is told only when its
    sprint paid points, and only once a later race adds up on top of it, or the season
    is over: until then its Grand Prix may be still to come.

    Args:
        by_driver: {round: {driver_id: (points, position)}} from the standings.
        by_team: the same for the teams.
        raced: {round: {driver_id: (constructor_id, points)}} from the results.
        over: whether nothing more can come.
    """
    settled: list[int] = []
    sprint_only: list[int] = []
    teams_seen: set[int] = set()
    drivers_had: dict[int, float] = {}
    teams_had: dict[int, float] = {}
    last = max(raced, default=0)
    for rnd in sorted(by_driver.keys() | by_team.keys() | raced.keys()):
        if rnd > last and not over:
            break
        entered = raced.get(rnd, {})
        teams_seen |= {cid for cid, _ in entered.values() if cid is not None}
        drivers = {did: points for did, (points, _) in by_driver.get(rnd, {}).items()}
        teams = {cid: points for cid, (points, _) in by_team.get(rnd, {}).items()}
        took = {did: now - drivers_had.get(did, 0) for did, now in drivers.items()}
        sprint = [paid - entered.get(did, (None, 0))[1] for did, paid in took.items()]
        # None for somebody who has no result here: a sprint was all he raced, and it
        # may have been for another team than his last one
        due: Counter[int | None] = Counter()
        for did, paid in took.items():
            due[entered.get(did, (None, 0))[0]] += paid
        short = [due[cid] - (now - teams_had.get(cid, 0)) for cid, now in teams.items()]
        adds_up = (
            entered.keys() | drivers_had.keys() <= drivers.keys()
            and teams_seen <= teams.keys()
            and _a_sprint(sprint)
            and -sum(by for by in short if by < 0) == due[None]
            and sum(by > 0 for by in short) <= 1
        )
        if not adds_up:
            logger.warning("Standings after round %d don't add up yet", rnd)
            return settled
        if entered:
            settled += [*sprint_only, rnd]
            sprint_only = []
        elif any(took.values()):
            sprint_only.append(rnd)
        drivers_had, teams_had = drivers, teams
    return settled + sprint_only if over else settled


def _build_season_table(db: Client, year: int) -> SeasonTable:
    empty = SeasonTable(season=year, rounds=[], drivers=[], teams=[])
    races = (db.table("races").select("id, round").eq("season", year).execute()).data
    round_of: dict[int, int] = {r["id"]: r["round"] for r in races or []}
    if not round_of:
        return empty
    results = fetch_all(
        lambda: db.table("race_results")
        .select(
            "id, driver_id, constructor_id, race_id, position_text, points, status, "
            "laps, constructors(ref)"
        )
        .in_("race_id", list(round_of))
        .order("id")
    )
    if not results:
        return empty
    raced: dict[int, dict[int, tuple[int | None, float]]] = defaultdict(dict)
    for row in results:
        paid = float(row.get("points") or 0)
        raced[round_of[row["race_id"]]][row["driver_id"]] = row["constructor_id"], paid

    driver_rows = _season_standings(db, year, "driver")
    team_rows = _season_standings(db, year, "constructor")
    by_driver, _ = _by_round_and_wins(driver_rows)
    by_team, _ = _by_round_and_wins(team_rows)
    rounds = _settled_rounds(by_driver, by_team, raced, over=year < _this_year())
    if not rounds:
        return empty
    last = rounds[-1]

    # How each Grand Prix ended for each driver, and who he drove for
    ended: dict[int, dict[int, str]] = defaultdict(dict)
    drove: dict[int, list[TeamFrom]] = defaultdict(list)
    for row in _by_round(results, round_of):
        did, rnd = row["driver_id"], round_of[row["race_id"]]
        if rnd > last:
            continue
        ended[did][rnd] = _ended(row)
        ref = (row.get("constructors") or {}).get("ref")
        if ref and (not drove[did] or drove[did][-1].ref != ref):
            drove[did].append(TeamFrom(ref=ref, from_round=rnd))

    def finals(rows: list[dict]) -> list[dict]:
        """The rows after the last round, in the order of the table."""
        return sorted(
            (r for r in rows if r["round"] == last), key=lambda r: r["position"]
        )

    def named(table: str, columns: str, rows: list[dict]) -> dict[int, dict]:
        ids = [r["entity_id"] for r in rows]
        found = db.table(table).select(columns).in_("id", ids).execute().data
        return {row["id"]: row for row in found or []}

    final_drivers, final_teams = finals(driver_rows), finals(team_rows)
    drivers = named("drivers", "id, ref, code, forename, surname", final_drivers)
    teams = named("constructors", "id, ref, name", final_teams)
    nobody = (None, None)
    schedule = load_schedule(year) or load_schedule(year, PAST_SCHEDULES)
    return SeasonTable(
        season=year,
        rounds=rounds,
        sprints=[r.round for r in schedule if r.sprint and r.round in rounds],
        drivers=[
            SeasonTableDriver(
                ref=drivers[did]["ref"],
                code=drivers[did].get("code"),
                forename=drivers[did]["forename"],
                surname=drivers[did]["surname"],
                position=row["position"],
                points=float(row["points"] or 0),
                wins=row.get("wins") or 0,
                teams=drove[did],
                after=[by_driver[rnd].get(did, nobody)[0] for rnd in rounds],
                places=[by_driver[rnd].get(did, nobody)[1] for rnd in rounds],
                results=[ended[did].get(rnd) for rnd in rounds],
            )
            for row in final_drivers
            if (did := row["entity_id"]) in drivers
        ],
        teams=[
            SeasonTableTeam(
                ref=teams[cid]["ref"],
                name=teams[cid]["name"],
                position=row["position"],
                points=float(row["points"] or 0),
                wins=row.get("wins") or 0,
                after=[by_team[rnd].get(cid, nobody)[0] for rnd in rounds],
            )
            for row in final_teams
            if (cid := row["entity_id"]) in teams
        ],
    )
