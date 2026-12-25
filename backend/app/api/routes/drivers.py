"""Drivers router — driver profiles and paginated race results."""

import logging
from collections.abc import Sequence, Set
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from supabase import Client

from app.briefing.title import Standing, points_left, title_decided
from app.db.supabase import fetch_all, get_supabase
from app.poles import has_pole
from app.race_days import local_date
from app.schedule import RoundSchedule, load_schedule

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/drivers", tags=["drivers"])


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


class CareerStats(BaseModel):
    races: int
    wins: int
    podiums: int
    poles: int
    points: float
    championships: int


class SeasonStat(BaseModel):
    season: int
    points: float
    wins: int
    races: int


class ConstructorBrief(BaseModel):
    id: int
    ref: str
    name: str
    nationality: str | None = None


class DriverProfile(BaseModel):
    id: int
    ref: str
    number: str | None = None
    code: str | None = None
    forename: str
    surname: str
    dob: str | None = None
    nationality: str | None = None
    url: str | None = None
    current_constructor: ConstructorBrief | None = None
    career_stats: CareerStats
    career_seasons: list[SeasonStat] = []


class RaceResultEntry(BaseModel):
    race_id: int
    race_name: str
    season: int
    round: int
    date: str | None = None
    # The day at the circuit: ``date`` is the UTC day, a Sunday for Las Vegas's
    # Saturday night race (app/race_days.py)
    local_date: str | None = None
    constructor_name: str | None = None
    grid: int | None = None
    position: int | None = None
    position_text: str | None = None
    points: float | None = None
    laps: int | None = None
    status: str | None = None
    time_millis: int | None = None
    fastest_lap_rank: int | None = None


class PaginatedDriverResults(BaseModel):
    total: int
    limit: int
    offset: int
    results: list[RaceResultEntry]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


# The first season stored here round by round, as it ran. Every season from it
# on gets a schedule file (scripts/fetch_schedule.py); earlier ones were loaded
# whole after they ended.
FIRST_SEASON_RUN_HERE = 2026


def _this_year() -> int:
    """This year: a season that may not be over. Tests pin it."""
    return datetime.now(UTC).year


def _season_schedule(season: int) -> list[RoundSchedule] | None:
    """The season's schedule file: [] when it has none, None when it can't be
    read (a file that's there but unreadable isn't the same as no file)."""
    try:
        return load_schedule(season)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        logger.warning("Schedule file for %s unreadable", season, exc_info=True)
        return None


def _title_decided(
    driver_id: int,
    latest: int,
    table: list[dict],
    schedule: Sequence[RoundSchedule],
    rounds: Set[int],
    with_results: Set[int],
) -> bool:
    """Whether a season's title is already his. It counts only with the
    season's schedule file and every run round's result; whatever the data
    can't settle isn't a title yet.

    - He leads the standings after ``latest``, the season's latest stored round.
    - The schedule file lists that round and every round in the races table.
      Without the file, or with one that misses a round, the rounds still to
      come aren't known.
    - Every round it lists up to ``latest`` has its Grand Prix result. A round
      without one is a Grand Prix cancelled or one not stored yet, and the data
      can't tell which (the briefing's rule, app/briefing/snapshot.py).
    - The standings' wins add up to those rounds. Jolpica counts Grand Prix
      wins only, so standings stored after a round's sprint, before its Grand
      Prix, fall one short.
    - The rounds after ``latest`` are still to come, with the sprints the file
      marks. With none left, the final order names the champion (countback
      settles a tie on points), as the briefing's does. Otherwise his lead
      over second place must be bigger than the points they hold (the maths in
      app/briefing/title.py), so it needs a second place stored with
      its points, and his: a lead over third, or over points not stored,
      isn't known.

    Args:
        driver_id:    The driver.
        latest:       The season's latest stored standings round.
        table:        Every driver's standings row after ``latest``.
        schedule:     The season's schedule file (load_schedule), or [].
        rounds:       The season's rounds in the races table.
        with_results: The rounds whose Grand Prix result is stored.
    """
    order = sorted(
        table, key=lambda row: (row["position"] is None, row["position"] or 0)
    )
    if not order or order[0]["position"] != 1 or order[0]["entity_id"] != driver_id:
        return False
    calendar = {r.round for r in schedule}
    if not (rounds | {latest}) <= calendar:
        return False
    run = {rnd for rnd in calendar if rnd <= latest}
    if not run <= with_results:
        return False
    if sum(row.get("wins") or 0 for row in order) != len(run):
        return False
    left = [r for r in schedule if r.round > latest]
    if not left:
        return True
    top = order[:2]
    if (
        len(top) < 2
        or top[1]["position"] != 2
        or any(row["points"] is None for row in top)
    ):
        return False
    return title_decided(
        [Standing(str(row["entity_id"]), float(row["points"])) for row in top],
        points_left("driver", len(left), sum(1 for r in left if r.sprint)),
    )


def _season_decided(
    db: Client,
    driver_id: int,
    season: int,
    latest: int,
    schedule: Sequence[RoundSchedule],
) -> bool:
    """_title_decided on the season's rows: its standings after ``latest``, its
    races and their Grand Prix winners (race_results holds Grand Prix results
    only).

    Args:
        db:        Supabase client.
        driver_id: The driver.
        season:    A season with a schedule file.
        latest:    Its latest stored standings round.
        schedule:  Its schedule file (load_schedule).
    """
    table = fetch_all(
        lambda: db.table("standings")
        .select("entity_id, position, points, wins")
        .eq("type", "driver")
        .eq("season", season)
        .eq("round", latest)
        .order("id")
    )
    races = fetch_all(
        lambda: db.table("races").select("id, round").eq("season", season).order("id")
    )
    round_of = {row["id"]: row["round"] for row in races}
    winners = (
        fetch_all(
            lambda: db.table("race_results")
            .select("race_id")
            .in_("race_id", list(round_of))
            .eq("position", 1)
            .order("id")
        )
        if round_of
        else []
    )
    return _title_decided(
        driver_id,
        latest,
        table,
        schedule,
        set(round_of.values()),
        {round_of[row["race_id"]] for row in winners},
    )


def _season_won(
    db: Client, driver_id: int, season: int, latest: int, this_year: int
) -> bool:
    """Whether a season he leads after ``latest``, its latest stored standings
    round, is his title.

    A season with a schedule file counts only once its rows settle it
    (_title_decided), in any year: on Jan 1 an unfinished season doesn't turn
    into a title. A season before FIRST_SEASON_RUN_HERE has no file and was
    loaded whole after it ended, so leading its latest stored round counts,
    as it always has. A later season with no file, or a
    file that can't be read, is no title: run round by round, its standings
    may stop short of its last race.

    Args:
        db:        Supabase client.
        driver_id: The driver.
        season:    The season.
        latest:    Its latest stored standings round.
        this_year: This year (_this_year).
    """
    schedule = _season_schedule(season)
    if schedule is None:
        return False
    if not schedule:
        return season < min(this_year, FIRST_SEASON_RUN_HERE)
    return _season_decided(db, driver_id, season, latest, schedule)


def _compute_career_stats(
    db: Client, driver_id: int, driver_ref: str
) -> tuple[CareerStats, list[SeasonStat]]:
    """Aggregate career stats and per-season breakdown for a driver.

    Fetches race_results once (with the race's season and round) for races,
    wins, podiums and poles (app/poles.py), and the driver's standings rows for
    each season's points (sprints included). Returns career totals and a
    chronological per-season summary.

    Args:
        db:         Supabase client.
        driver_id:  Primary key of the driver.
        driver_ref: The driver's ref, for the one pole that isn't on the grid.

    Returns:
        Tuple of (CareerStats, list[SeasonStat]) sorted by season ascending.
    """
    # Single query — join races to get season for per-season breakdown
    results = (
        db.table("race_results")
        .select("position, points, grid, races(season, round)")
        .eq("driver_id", driver_id)
        .execute()
    )
    rows = results.data or []

    total_races = 0
    wins = 0
    podiums = 0
    poles = 0

    # Per-season accumulators: {season: {points, wins, races}}
    season_agg: dict[int, dict[str, float | int]] = {}

    for r in rows:
        pos = r.get("position")
        pts = float(r["points"]) if r.get("points") is not None else 0.0
        race = r.get("races") or {}
        season = race.get("season")

        total_races += 1
        if has_pole(driver_ref, r.get("grid"), season, race.get("round")):
            poles += 1
        if pos == 1:
            wins += 1
        if pos in (1, 2, 3):
            podiums += 1

        if season is not None:
            if season not in season_agg:
                season_agg[season] = {"points": 0.0, "wins": 0, "races": 0}
            season_agg[season]["races"] = int(season_agg[season]["races"]) + 1
            season_agg[season]["points"] = float(season_agg[season]["points"]) + pts
            if pos == 1:
                season_agg[season]["wins"] = int(season_agg[season]["wins"]) + 1

    # race_results hold Grand Prix points only, so a season with sprints came up
    # short (Antonelli's 2026 read 371 where the standings say 402). A season's
    # points come from the driver's latest standings in it, sprints included,
    # plus any Grand Prix points from later rounds (standings stored before the
    # latest results); race_results alone for a season with no stored standings.
    standings_rows = (
        db.table("standings")
        .select("season, round, points")
        .eq("entity_id", driver_id)
        .eq("type", "driver")
        .execute()
    )
    latest_standing: dict[int, tuple[int, float]] = {}
    for row in standings_rows.data or []:
        s, rnd = row.get("season"), row.get("round")
        if s is None or rnd is None or row.get("points") is None:
            continue
        if s not in latest_standing or rnd > latest_standing[s][0]:
            latest_standing[s] = (rnd, float(row["points"]))
    for season, agg in season_agg.items():
        if season not in latest_standing:
            continue
        standing_round, standing_points = latest_standing[season]
        later = sum(
            float(r["points"])
            for r in rows
            if r.get("points") is not None
            and (r.get("races") or {}).get("season") == season
            and ((r.get("races") or {}).get("round") or 0) > standing_round
        )
        agg["points"] = standing_points + later
    # A row with no season can't be matched to standings; it keeps its own points.
    no_season_points = sum(
        float(r["points"])
        for r in rows
        if r.get("points") is not None and (r.get("races") or {}).get("season") is None
    )
    total_points = no_season_points + sum(
        float(d["points"]) for d in season_agg.values()
    )

    career_seasons = [
        SeasonStat(
            season=s,
            points=round(float(d["points"]), 1),
            wins=int(d["wins"]),
            races=int(d["races"]),
        )
        for s, d in sorted(season_agg.items())
    ]

    # Championships: a season he leads after its latest stored round, once
    # that's his title (_season_won). Leading a season still running isn't.
    # The latest round comes from every driver's rows, not the leaders' alone:
    # standings stored without their leader's row (a driver not in the
    # database yet) would otherwise leave an earlier round's leader standing.
    led = fetch_all(
        lambda: db.table("standings")
        .select("season, round")
        .eq("entity_id", driver_id)
        .eq("type", "driver")
        .eq("position", 1)
        .order("id")
    )
    led_after = {(row["season"], row["round"]) for row in led}
    # One row a season: reading every driver's rows to take their highest round
    # was about 2,700 rows for a six-time leader, and Supabase's free plan
    # meters database reads (the bandwidth guard meters only replies)
    latest: dict[int, int] = {}
    for season in sorted({season for season, _ in led_after}):
        top = (
            db.table("standings")
            .select("round")
            .eq("type", "driver")
            .eq("season", season)
            .order("round", desc=True)
            .limit(1)
            .execute()
        )
        if top.data:
            latest[season] = top.data[0]["round"]
    this_year = _this_year()
    championships = sum(
        1
        for season, rnd in latest.items()
        if (season, rnd) in led_after
        and _season_won(db, driver_id, season, rnd, this_year)
    )

    career_stats = CareerStats(
        races=total_races,
        wins=wins,
        podiums=podiums,
        poles=poles,
        points=total_points,
        championships=championships,
    )
    return career_stats, career_seasons


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.get("/{driver_ref}", response_model=DriverProfile)
def get_driver(driver_ref: str, db: DB) -> DriverProfile:
    """Return a driver's profile with aggregated career statistics.

    The ``current_constructor`` is determined by the constructor in the
    driver's most recent race result row.

    Args:
        driver_ref: URL-slug reference for the driver (e.g. ``"verstappen"``).
        db:         Injected Supabase client.

    Raises:
        HTTPException: 404 when no driver with that ref exists.
    """
    driver_result = (
        db.table("drivers").select("*").eq("ref", driver_ref).limit(1).execute()
    )
    drivers = driver_result.data or []
    if not drivers:
        raise HTTPException(status_code=404, detail=f"Driver '{driver_ref}' not found")

    driver_row = drivers[0]
    driver_id = driver_row["id"]

    # Current constructor: constructor from latest race result
    latest_result = (
        db.table("race_results")
        .select("constructors(id, ref, name, nationality), races(season, round)")
        .eq("driver_id", driver_id)
        .order("race_id", desc=True)
        .limit(1)
        .execute()
    )
    current_constructor: ConstructorBrief | None = None
    if latest_result.data:
        c = latest_result.data[0].get("constructors")
        if c and c.get("id"):
            current_constructor = ConstructorBrief(
                id=c["id"],
                ref=c["ref"],
                name=c["name"],
                nationality=c.get("nationality"),
            )

    career_stats, career_seasons = _compute_career_stats(
        db, driver_id, driver_row["ref"]
    )

    raw_number = driver_row.get("number")
    return DriverProfile(
        id=driver_row["id"],
        ref=driver_row["ref"],
        number=str(raw_number) if raw_number is not None else None,
        code=driver_row.get("code"),
        forename=driver_row["forename"],
        surname=driver_row["surname"],
        dob=driver_row.get("dob"),
        nationality=driver_row.get("nationality"),
        url=driver_row.get("url"),
        current_constructor=current_constructor,
        career_stats=career_stats,
        career_seasons=career_seasons,
    )


@router.get("/{driver_ref}/results", response_model=PaginatedDriverResults)
def get_driver_results(
    driver_ref: str,
    db: DB,
    season: Annotated[int | None, Query(ge=1950, le=2100)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedDriverResults:
    """Return paginated race results for a driver, optionally filtered by season.

    Args:
        driver_ref: URL-slug reference for the driver (e.g. ``"hamilton"``).
        db:         Injected Supabase client.
        season:     Optional season filter (e.g. ``2024``).
        limit:      Maximum number of results to return (default 50, max 200).
        offset:     Number of results to skip for pagination (default 0).

    Raises:
        HTTPException: 404 when the driver does not exist.
    """
    driver_result = (
        db.table("drivers").select("id").eq("ref", driver_ref).limit(1).execute()
    )
    drivers = driver_result.data or []
    if not drivers:
        raise HTTPException(status_code=404, detail=f"Driver '{driver_ref}' not found")
    driver_id = drivers[0]["id"]

    # Fetch race results joined with races and constructors.
    # When a season filter is requested we must fetch all rows for the driver
    # and filter in Python, because supabase-py does not expose PostgREST
    # nested-resource filter syntax (e.g. `races.season=eq.2024`) cleanly.
    # For the unfiltered case we use DB-level pagination for efficiency.
    base_query = (
        db.table("race_results")
        .select(
            "race_id, grid, position, position_text, points, laps, status, "
            "time_millis, fastest_lap_rank, "
            "races(id, name, season, round, date, time, circuits(ref)), "
            "constructors(name)"
        )
        .eq("driver_id", driver_id)
        .order("race_id", desc=True)
    )

    if season is not None:
        # Fetch everything and filter/paginate in Python
        all_result = base_query.execute()
        all_rows = [
            r
            for r in (all_result.data or [])
            if (r.get("races") or {}).get("season") == season
        ]
        total = len(all_rows)
        rows = all_rows[offset : offset + limit]
    else:
        # DB-level pagination; count separately
        count_result = (
            db.table("race_results")
            .select("race_id", count="exact")
            .eq("driver_id", driver_id)
            .execute()
        )
        total = count_result.count or 0
        paged_result = base_query.range(offset, offset + limit - 1).execute()
        rows = paged_result.data or []

    entries: list[RaceResultEntry] = []
    for row in rows:
        race = row.get("races") or {}
        constructor = row.get("constructors") or {}
        entries.append(
            RaceResultEntry(
                race_id=row["race_id"],
                race_name=race.get("name", ""),
                season=race.get("season", 0),
                round=race.get("round", 0),
                date=race.get("date"),
                local_date=local_date(
                    race.get("season", 0),
                    race.get("round", 0),
                    race.get("date"),
                    race.get("time"),
                    (race.get("circuits") or {}).get("ref"),
                ),
                constructor_name=constructor.get("name"),
                grid=row.get("grid"),
                position=row.get("position"),
                position_text=row.get("position_text"),
                points=float(row["points"]) if row.get("points") is not None else None,
                laps=row.get("laps"),
                status=row.get("status"),
                time_millis=row.get("time_millis"),
                fastest_lap_rank=row.get("fastest_lap_rank"),
            )
        )

    return PaginatedDriverResults(
        total=total,
        limit=limit,
        offset=offset,
        results=entries,
    )
