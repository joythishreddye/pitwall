"""Auto-generate knowledge Markdown docs from seeded F1 database.

Generates:
- Driver profiles for the current grid (drivers/ directory)
- Team profiles for all constructors (teams/ directory)
- Race summaries for all races (races/ directory)
- Season pages: how each season's titles were won (seasons/ directory)
- Circuit records: how the Grands Prix at each circuit went (records/ directory)
"""

import logging
from collections.abc import Callable, Iterable
from pathlib import Path

from supabase import Client

from app.db.supabase import fetch_all as _fetch_all
from app.ingestion.circuit_records import write_circuit_records
from app.ingestion.season_story import Entry, Finish, SeasonData, season_page
from app.poles import has_pole
from app.race_days import local_date
from app.race_status import DISQUALIFIED as _DISQUALIFIED
from app.race_status import did_not_start as _did_not_start
from app.race_status import is_dnf as _is_dnf
from app.schedule import DATA_DIR, RoundSchedule, load_schedule

logger = logging.getLogger(__name__)

KNOWLEDGE_DIR = Path(__file__).resolve().parents[2] / "knowledge"
CURRENT_SEASON = 2026
FIRST_SEASON_IN_DB = 2018


def _count_titles(
    leader_rows: Iterable[dict],
    is_complete: Callable[[int], bool],
) -> dict[int, int]:
    """Count championships per entity from P1 standings rows.

    Only seasons that are complete count: the leader of a season in progress
    is not a champion yet.
    """
    champions: dict[int, int] = {}
    for season in {row["season"] for row in leader_rows}:
        if not is_complete(season):
            continue
        season_rows = [r for r in leader_rows if r["season"] == season]
        final = max(season_rows, key=lambda r: r["round"])
        champions[final["entity_id"]] = champions.get(final["entity_id"], 0) + 1
    return champions


def _unique_in_order(refs: Iterable[str]) -> list[str]:
    """Drop repeats but keep first-seen order (podium order), so regenerated
    docs don't reorder their metadata from run to run as a set would."""
    return list(dict.fromkeys(refs))


# Jolpica's positionText when a driver has no finishing place
_POSITION_CODES = {
    "R": "retired",
    "D": "disqualified",
    "E": "excluded",
    "W": "withdrew",
    "F": "did not qualify",
    "N": "not classified",
}


def _finish_text(position_text: str | None, position: int | None) -> str:
    """ "P3", or what Jolpica's code stands for ("retired", not "PR")."""
    text = (position_text or "").strip()
    if text.isdigit():
        return f"P{text}"
    if text in _POSITION_CODES:
        return _POSITION_CODES[text]
    if text:
        return text
    return f"P{position}" if position else "no classified finish"


def _start_text(grid: int | None) -> str:
    """Jolpica's grid 0 is a pit lane start, not P0."""
    if grid == 0:
        return "started from the pit lane"
    return f"started P{grid}" if grid else "start position unknown"


def _driver_name(row: dict) -> str:
    d = row["drivers"]
    return f"{d['forename']} {d['surname']}"


def _recent_line(row: dict) -> str:
    """One race in a driver's Recent Results; a non-starter has no start."""
    race = row["races"]
    head = f"- Round {race['round']} {race['name']}"
    if _did_not_start(row):
        return f"{head}: did not start"
    finish = _finish_text(row.get("position_text"), row.get("position"))
    return f"{head}: {finish} ({_start_text(row['grid'])})"


def _non_finisher_sections(results: Iterable[dict], race_title: str) -> str:
    """A race doc's retirements, non-starters and disqualifications, each
    under its own heading, so none reads as another (#39).

    The lists share one ## section, with a line naming the race: the chunker
    splits on ## and drops a chunk under 20 words, which a section holding
    one short name would be.
    """
    retired, absent, disqualified = [], [], []
    for r in results:
        if _did_not_start(r):
            absent.append(f"- {_driver_name(r)}")
        elif r["status"] in _DISQUALIFIED:
            disqualified.append(
                f"- {_driver_name(r)}: {r['status']} ({_start_text(r['grid'])})"
            )
        elif _is_dnf(r):
            retired.append(
                f"- {_driver_name(r)}: {r['status']} ({_start_text(r['grid'])})"
            )
    lists = [
        f"### {heading}\n\n{chr(10).join(lines)}"
        for heading, lines in (
            ("Retirements/DNFs", retired),
            ("Did not start", absent),
            ("Disqualified", disqualified),
        )
        if lines
    ]
    if not lists:
        return ""
    return (
        "\n## Non-finishers\n\n"
        f"Drivers who retired, didn't start or were disqualified at the {race_title}:"
        f"\n\n{(chr(10) * 2).join(lists)}\n"
    )


# The name readers use for a team whose data name differs (Jolpica says
# "RB F1 Team" and "Red Bull"); the linker maps both names already
_TEAM_OTHER_NAMES = {"rb": "Racing Bulls", "red_bull": "Red Bull Racing"}


def _other_name_line(constructor_ref: str) -> str:
    """A team doc's "Also called" line, or nothing."""
    name = _TEAM_OTHER_NAMES.get(constructor_ref)
    return f"**Also called:** {name}\n" if name else ""


def _breakdown_note(
    driver_id: int, driver_teams: dict[int, set], driver_points: dict[int, float]
) -> str:
    """Why a team doc's driver line counts Grand Prix points only, or "" when
    it shows the driver's standings points, sprints included (#39)."""
    if len(driver_teams.get(driver_id, set())) > 1:
        return " (Grand Prix points only: also drove for another team)"
    if driver_id not in driver_points:
        return " (Grand Prix points only: not in the standings yet)"
    return ""


def _final_points(rows: Iterable[dict]) -> dict[int, float]:
    """Sum each entity's points from its last stored round of every season.

    Standings include sprint points, which race results don't (#39).
    """
    last: dict[tuple[int, int], tuple[int, float]] = {}
    for row in rows:
        key = (row["entity_id"], row["season"])
        if key not in last or row["round"] > last[key][0]:
            last[key] = (row["round"], row["points"] or 0.0)
    totals: dict[int, float] = {}
    for (entity_id, _season), (_round, points) in last.items():
        totals[entity_id] = totals.get(entity_id, 0.0) + points
    return totals


def _format_time(ms: int | None) -> str:
    """Format a duration: M:SS.sss for laps, H:MM:SS.sss for full races."""
    if not ms:
        return "N/A"
    hours, rem = divmod(ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds = rem / 1000
    if hours:
        return f"{hours}:{minutes:02d}:{seconds:06.3f}"
    return f"{minutes}:{seconds:06.3f}"


def _format_gap(ms: int | None, winner_ms: int | None) -> str:
    """Format gap to winner."""
    if not ms or not winner_ms:
        return ""
    gap = (ms - winner_ms) / 1000
    return f"+{gap:.3f}s"


def _title_leaders(supabase: Client) -> list[dict]:
    """Every round's driver standings leader, all seasons, for the title
    counts. Read in pages: 1950 to today is well past PostgREST's 1,000-row
    cap once f1db's backfill (#18) lands."""
    return _fetch_all(
        lambda: supabase.table("standings")
        .select("entity_id, season, round")
        .eq("type", "driver")
        .eq("position", 1)
        .order("id")
    )


def _all_races(supabase: Client) -> list[dict]:
    """Every race in season and round order, read in pages for the same
    reason (about 1,150 races from 1950)."""
    return _fetch_all(
        lambda: supabase.table("races")
        .select("id, season, round, name, date, time, circuits(name, ref)")
        .order("season")
        .order("round")
        .order("id")
    )


def generate_driver_profiles(supabase: Client) -> int:
    """Generate Markdown profiles for all drivers on the current grid."""
    out_dir = KNOWLEDGE_DIR / "drivers"
    out_dir.mkdir(parents=True, exist_ok=True)

    # Get race IDs for current season
    season_races = (
        supabase.table("races")
        .select("id, season, round, name, date, circuits(name, ref)")
        .eq("season", CURRENT_SEASON)
        .order("round")
        .execute()
    )
    race_ids = [r["id"] for r in season_races.data]
    race_map = {r["id"]: r for r in season_races.data}

    # Fetch results for those races
    current_results_raw = (
        supabase.table("race_results")
        .select(
            "race_id, driver_id, constructor_id, grid, position,"
            " position_text, points, laps, status, time_millis,"
            " fastest_lap_rank,"
            " drivers!inner(id, ref, forename, surname, nationality,"
            " code, dob),"
            " constructors!inner(id, ref, name, nationality)"
        )
        .in_("race_id", race_ids)
        .execute()
    )

    # Attach race info and sort by round
    for row in current_results_raw.data:
        row["races"] = race_map[row["race_id"]]
    current_results_raw.data.sort(
        key=lambda r: r["races"]["round"],
    )

    if not current_results_raw.data:
        logger.warning("No results for season %d", CURRENT_SEASON)
        return 0

    # Group by driver
    drivers: dict[int, dict] = {}
    for row in current_results_raw.data:
        did = row["driver_id"]
        if did not in drivers:
            d = row["drivers"]
            c = row["constructors"]
            drivers[did] = {
                "info": d,
                "team": c,
                "season_results": [],
            }
        drivers[did]["season_results"].append(row)
        # Rows go in round order, so a driver who moved mid-season ends on
        # his latest team
        drivers[did]["team"] = row["constructors"]

    # Fetch career stats for all grid drivers
    driver_ids = list(drivers.keys())

    all_results = _fetch_all(
        lambda: supabase.table("race_results")
        .select("id, driver_id, position, points, status, grid, races(season, round)")
        .in_("driver_id", driver_ids)
        .order("id")
    )

    # Compute career stats
    career: dict[int, dict] = {}
    for did in driver_ids:
        career[did] = {
            "races": 0,
            "wins": 0,
            "podiums": 0,
            "poles": 0,
            "points": 0.0,
        }

    for row in all_results:
        did = row["driver_id"]
        if did not in career:
            continue
        career[did]["races"] += 1
        career[did]["points"] += row["points"] or 0
        pos = row["position"]
        if pos == 1:
            career[did]["wins"] += 1
        if pos and pos <= 3:
            career[did]["podiums"] += 1
        race = row.get("races") or {}
        ref = drivers[did]["info"]["ref"]
        if has_pole(ref, row.get("grid"), race.get("season"), race.get("round")):
            career[did]["poles"] += 1

    # Points since 2018 from each season's final standings, sprints included
    career_points = _final_points(
        _fetch_all(
            lambda: supabase.table("standings")
            .select("id, entity_id, season, round, points")
            .eq("type", "driver")
            .in_("entity_id", driver_ids)
            .order("id")
        )
    )

    # Championship titles: final-round P1 of completed seasons only. The
    # current season is complete once every scheduled race has results.
    current_complete = len({r["race_id"] for r in current_results_raw.data}) >= len(
        race_ids
    )
    championships = _count_titles(
        _title_leaders(supabase),
        lambda season: season < CURRENT_SEASON or current_complete,
    )

    # Season points from the standings table: race results alone miss sprints
    latest_driver_standings = (
        supabase.table("standings")
        .select("entity_id, points, round")
        .eq("type", "driver")
        .eq("season", CURRENT_SEASON)
        .execute()
    ).data
    standings_points: dict[int, float] = {}
    standings_round: dict[int, int] = {}
    for row in latest_driver_standings:
        eid = row["entity_id"]
        if row["round"] >= standings_round.get(eid, -1):
            standings_round[eid] = row["round"]
            standings_points[eid] = row["points"] or 0

    count = 0
    for did, data in drivers.items():
        d = data["info"]
        team = data["team"]
        results = data["season_results"]
        stats = career[did]

        # Season performance (standings points include sprints)
        season_points = standings_points.get(
            did, sum(r["points"] or 0 for r in results)
        )
        season_wins = sum(1 for r in results if r["position"] == 1)
        season_podiums = sum(1 for r in results if r["position"] and r["position"] <= 3)
        best_finish = min(
            (r["position"] for r in results if r["position"]),
            default=None,
        )
        dnfs = sum(1 for r in results if _is_dnf(r))

        # Recent results (last 5)
        recent = results[-5:]
        recent_lines = [_recent_line(r) for r in recent]

        md = f"""---
category: driver
driver_ref: {d["ref"]}
constructor_ref: {team["ref"]}
knowledge_level: all
tags:
  - {d["ref"]}
  - {team["ref"]}
  - {d["nationality"].lower()}
---

# {d["forename"]} {d["surname"]} — Driver Profile

## Overview

**Full Name:** {d["forename"]} {d["surname"]}
**Nationality:** {d["nationality"]}
**Driver Code:** {d["code"]}
**Current Team:** {team["name"]} ({CURRENT_SEASON} season)

## Statistics since {FIRST_SEASON_IN_DB} (not full career totals)

- **Races:** {stats["races"]}
- **Wins:** {stats["wins"]}
- **Podiums:** {stats["podiums"]}
- **Pole Positions:** {stats["poles"]}
- **Points (including sprints):** {career_points.get(did, stats["points"]):.1f}
- **World Championships since {FIRST_SEASON_IN_DB}:** {championships.get(did, 0)}

## {CURRENT_SEASON} Season Performance

- **Points (including sprints):** {season_points:.0f}
- **Wins:** {season_wins}
- **Podiums:** {season_podiums}
- **Best Finish:** P{best_finish if best_finish else "N/A"}
- **DNFs:** {dnfs}
- **Races Entered:** {len(results)}

## Recent Results ({CURRENT_SEASON})

{chr(10).join(recent_lines)}
"""
        filepath = out_dir / f"{d['ref']}.md"
        filepath.write_text(md.strip() + "\n", encoding="utf-8")
        count += 1
        logger.info("  Driver: %s %s → %s", d["forename"], d["surname"], filepath.name)

    return count


def generate_team_profiles(supabase: Client) -> int:
    """Generate Markdown profiles for all constructors."""
    out_dir = KNOWLEDGE_DIR / "teams"
    out_dir.mkdir(parents=True, exist_ok=True)

    # Get constructor standings for current season
    standings = (
        supabase.table("standings")
        .select("entity_id, position, points, wins, season, round")
        .eq("type", "constructor")
        .eq("season", CURRENT_SEASON)
        .order("round", desc=True)
        .execute()
    )

    if not standings.data:
        logger.warning("No constructor standings for %d", CURRENT_SEASON)
        return 0

    # Get latest round
    max_round = max(r["round"] for r in standings.data)
    latest = [r for r in standings.data if r["round"] == max_round]

    # Get constructor info
    constructor_ids = [r["entity_id"] for r in latest]
    constructors = (
        supabase.table("constructors")
        .select("id, ref, name, nationality")
        .in_("id", constructor_ids)
        .execute()
    )
    cmap = {c["id"]: c for c in constructors.data}

    # Get current season race IDs
    season_races = (
        supabase.table("races").select("id").eq("season", CURRENT_SEASON).execute()
    )
    season_race_ids = [r["id"] for r in season_races.data]

    # Get current season results per constructor
    season_results = (
        supabase.table("race_results")
        .select(
            "constructor_id, driver_id, position, position_text, points,"
            " status, laps, drivers!inner(ref, forename, surname, code)"
        )
        .in_("race_id", season_race_ids)
        .in_("constructor_id", constructor_ids)
        .execute()
    )

    # Points from the standings, which include sprints (#39): each season's
    # final round for the totals since 2018, and this season's latest round
    # for each driver
    team_points = _final_points(
        _fetch_all(
            lambda: supabase.table("standings")
            .select("id, entity_id, season, round, points")
            .eq("type", "constructor")
            .in_("entity_id", constructor_ids)
            .order("id")
        )
    )
    driver_points = _final_points(
        _fetch_all(
            lambda: supabase.table("standings")
            .select("id, entity_id, season, round, points")
            .eq("type", "driver")
            .eq("season", CURRENT_SEASON)
            .order("id")
        )
    )
    # A driver's standings points cover every team he drove for this season
    driver_teams: dict[int, set[int]] = {}
    for row in season_results.data:
        driver_teams.setdefault(row["driver_id"], set()).add(row["constructor_id"])

    # Group results by constructor
    team_results: dict[int, list] = {cid: [] for cid in constructor_ids}
    team_drivers: dict[int, set] = {cid: set() for cid in constructor_ids}
    for row in season_results.data:
        cid = row["constructor_id"]
        team_results[cid].append(row)
        d = row["drivers"]
        team_drivers[cid].add(f"{d['forename']} {d['surname']} ({d['code']})")

    # Career stats per constructor
    all_career = _fetch_all(
        lambda: supabase.table("race_results")
        .select("id, constructor_id, position, points")
        .in_("constructor_id", constructor_ids)
        .order("id")
    )
    career_stats: dict[int, dict] = {
        cid: {"races": 0, "wins": 0, "podiums": 0, "points": 0.0}
        for cid in constructor_ids
    }
    for row in all_career:
        cid = row["constructor_id"]
        if cid not in career_stats:
            continue
        career_stats[cid]["races"] += 1
        career_stats[cid]["points"] += row["points"] or 0
        pos = row["position"]
        if pos == 1:
            career_stats[cid]["wins"] += 1
        if pos and pos <= 3:
            career_stats[cid]["podiums"] += 1

    count = 0
    for stand in sorted(latest, key=lambda r: r["position"]):
        cid = stand["entity_id"]
        c = cmap.get(cid)
        if not c:
            continue

        results = team_results.get(cid, [])
        drivers_list = sorted(team_drivers.get(cid, set()))
        cs = career_stats.get(cid, {})

        # Season breakdown
        season_podiums = sum(1 for r in results if r["position"] and r["position"] <= 3)
        season_dnfs = sum(1 for r in results if _is_dnf(r))

        # Per-driver breakdown
        driver_breakdown: dict[str, dict] = {}
        for r in results:
            d = r["drivers"]
            name = f"{d['forename']} {d['surname']}"
            if name not in driver_breakdown:
                driver_breakdown[name] = {
                    "driver_id": r["driver_id"],
                    "points": 0,
                    "best": 99,
                    "races": 0,
                }
            driver_breakdown[name]["points"] += r["points"] or 0
            driver_breakdown[name]["races"] += 1
            if r["position"] and r["position"] < driver_breakdown[name]["best"]:
                driver_breakdown[name]["best"] = r["position"]

        for stats in driver_breakdown.values():
            did = stats["driver_id"]
            stats["note"] = _breakdown_note(did, driver_teams, driver_points)
            if not stats["note"]:
                stats["points"] = driver_points[did]

        driver_lines = []
        for name, stats in sorted(
            driver_breakdown.items(),
            key=lambda x: -x[1]["points"],
        ):
            best = stats["best"] if stats["best"] < 99 else "N/A"
            driver_lines.append(
                f"- **{name}:** {stats['points']:.0f} pts{stats['note']},"
                f" best P{best} in {stats['races']} races"
            )

        md = f"""---
category: team
constructor_ref: {c["ref"]}
knowledge_level: all
tags:
  - {c["ref"]}
  - {c["nationality"].lower()}
  - constructors-championship
---

# {c["name"]} — Team Profile

## Overview

**Full Name:** {c["name"]}
{_other_name_line(c["ref"])}**Nationality:** {c["nationality"]}
**{CURRENT_SEASON} Drivers:** {", ".join(drivers_list)}

## {CURRENT_SEASON} Season Performance

- **Championship Position:** P{stand["position"]}
- **Points:** {stand["points"]}
- **Wins:** {stand["wins"]}
- **Podiums:** {season_podiums}
- **DNFs:** {season_dnfs}

## {CURRENT_SEASON} Driver Breakdown (points include sprints)

{chr(10).join(driver_lines)}

## Statistics since {FIRST_SEASON_IN_DB} (not full team history)

- **Race Entries:** {cs.get("races", 0)}
- **Wins:** {cs.get("wins", 0)}
- **Podiums:** {cs.get("podiums", 0)}
- **Total Points (including sprints):** {team_points.get(cid, cs.get("points", 0)):.1f}
"""
        filepath = out_dir / f"{c['ref']}.md"
        filepath.write_text(md.strip() + "\n", encoding="utf-8")
        count += 1
        logger.info("  Team: %s → %s", c["name"], filepath.name)

    return count


def generate_race_summaries(supabase: Client) -> int:
    """Generate Markdown summaries for all races in the database."""
    out_dir = KNOWLEDGE_DIR / "races"
    out_dir.mkdir(parents=True, exist_ok=True)

    races = _all_races(supabase)
    if not races:
        logger.warning("No races found")
        return 0

    # Fetch all results in batches by season to avoid huge queries
    all_race_ids = [r["id"] for r in races]

    # Process in batches of 50 races
    batch_size = 50
    results_by_race: dict[int, list] = {rid: [] for rid in all_race_ids}

    # Every batch is paged: 50 races of results or pit stops can exceed the
    # 1,000-row response cap (2024 summaries lost their pit data this way).
    for i in range(0, len(all_race_ids), batch_size):
        batch_ids = all_race_ids[i : i + batch_size]
        batch_results = _fetch_all(
            lambda ids=batch_ids: supabase.table("race_results")
            .select(
                "id, race_id, driver_id, constructor_id, grid, position,"
                " position_text, points, laps, status, time_millis,"
                " fastest_lap_rank,"
                " drivers!inner(ref, forename, surname, code),"
                " constructors!inner(ref, name)"
            )
            .in_("race_id", ids)
            .order("id")
        )
        for row in batch_results:
            results_by_race[row["race_id"]].append(row)
    for rows in results_by_race.values():
        rows.sort(key=lambda r: (r["position"] is None, r["position"] or 0))

    # Fetch pit stops per race
    pit_data: dict[int, list] = {rid: [] for rid in all_race_ids}
    for i in range(0, len(all_race_ids), batch_size):
        batch_ids = all_race_ids[i : i + batch_size]
        pits = _fetch_all(
            lambda ids=batch_ids: supabase.table("pit_stops")
            .select(
                "id, race_id, driver_id, stop_number, lap, duration_ms,"
                " drivers!inner(code, surname)"
            )
            .in_("race_id", ids)
            .order("id")
        )
        for row in pits:
            pit_data[row["race_id"]].append(row)

    count = 0
    for race in races:
        rid = race["id"]
        results = results_by_race.get(rid, [])
        if not results:
            continue

        circuit = race.get("circuits") or {}
        circuit_name = circuit.get("name", "Unknown Circuit")
        circuit_ref = circuit.get("ref", "unknown")

        # Sort by position
        finished = [r for r in results if r["position"] is not None]
        finished.sort(key=lambda r: r["position"])
        if not finished:
            continue

        winner = finished[0]
        podium = finished[:3]
        winner_time = winner.get("time_millis")

        # Podium lines
        podium_lines = []
        for r in podium:
            d = r["drivers"]
            c = r["constructors"]
            gap = _format_gap(r["time_millis"], winner_time)
            grid_delta = (r["grid"] or 0) - (r["position"] or 0)
            delta_str = (
                ""
                if not r["grid"]
                else f" (+{grid_delta} places)"
                if grid_delta > 0
                else f" ({grid_delta} places)"
                if grid_delta < 0
                else " (same as grid)"
            )
            podium_lines.append(
                f"- **P{r['position']}:** {d['forename']} {d['surname']}"
                f" ({c['name']}) — {_start_text(r['grid'])}"
                f"{delta_str} {gap}"
            )

        # Biggest movers (gained most positions)
        movers = []
        for r in finished:
            if r["grid"] and r["position"]:
                gain = r["grid"] - r["position"]
                if gain >= 3:
                    d = r["drivers"]
                    movers.append(
                        f"- {d['forename']} {d['surname']}:"
                        f" P{r['grid']} → P{r['position']}"
                        f" (+{gain} places)"
                    )
        movers.sort(
            key=lambda x: -int(x.split("+")[1].split(" ")[0]),
        )

        # Fastest lap
        fl_holder = None
        for r in finished:
            if r.get("fastest_lap_rank") == 1:
                d = r["drivers"]
                fl_holder = f"{d['forename']} {d['surname']}"
                break

        # Pit stop summary
        pits = pit_data.get(rid, [])
        pit_summary = ""
        if pits:
            # Count stops per driver
            driver_stops: dict[str, int] = {}
            for p in pits:
                code = p["drivers"]["code"]
                driver_stops[code] = max(
                    driver_stops.get(code, 0),
                    p["stop_number"],
                )
            one_stop = sum(1 for v in driver_stops.values() if v == 1)
            two_stop = sum(1 for v in driver_stops.values() if v == 2)
            three_plus = sum(1 for v in driver_stops.values() if v >= 3)
            parts = []
            if one_stop:
                parts.append(f"{one_stop} drivers on 1-stop")
            if two_stop:
                parts.append(f"{two_stop} on 2-stop")
            if three_plus:
                parts.append(f"{three_plus} on 3+ stops")
            pit_summary = ", ".join(parts) if parts else "No pit data"

        # Driver refs for metadata
        driver_refs = [r["drivers"]["ref"] for r in podium]
        constructor_refs = _unique_in_order(r["constructors"]["ref"] for r in podium)

        w = winner["drivers"]
        wc = winner["constructors"]
        day = local_date(
            race["season"], race["round"], race["date"], race.get("time"), circuit_ref
        )

        md = f"""---
category: race
season: {race["season"]}
round: {race["round"]}
circuit_ref: {circuit_ref}
driver_refs:
{chr(10).join(f"  - {ref}" for ref in driver_refs)}
constructor_refs:
{chr(10).join(f"  - {ref}" for ref in constructor_refs)}
knowledge_level: all
tags:
  - {circuit_ref}
  - {race["season"]}-season
---

# {race["name"]} {race["season"]} — Race Summary

**Date:** {day}
**Circuit:** {circuit_name}
**Winner:** {w["forename"]} {w["surname"]} ({wc["name"]})
**Winner Time:** {_format_time(winner_time)}
**Fastest Lap:** {fl_holder or "N/A"}

## Podium

{chr(10).join(podium_lines)}

## Full Results (Top 10)

"""
        # Top 10
        for r in finished[:10]:
            d = r["drivers"]
            c = r["constructors"]
            pts = f"{r['points']:.0f} pts" if r["points"] else "0 pts"
            md += (
                f"| P{r['position']} | {d['forename']} {d['surname']}"
                f" | {c['name']} | {pts} |\n"
            )

        if movers:
            md += f"\n## Biggest Movers\n\n{chr(10).join(movers[:5])}\n"

        md += _non_finisher_sections(results, f"{race['name']} {race['season']}")

        if pit_summary:
            md += f"\n## Pit Strategy\n\n{pit_summary}\n"

        filename = f"{race['season']}-r{race['round']:02d}-{circuit_ref}.md"
        filepath = out_dir / filename
        filepath.write_text(md.strip() + "\n", encoding="utf-8")
        count += 1

    logger.info("  Generated %d race summaries", count)
    return count


def _season_data(
    supabase: Client, season: int, races: list[dict], schedule: list[RoundSchedule]
) -> SeasonData:
    """Read one season's standings after every round and its Grand Prix results."""
    standings = _fetch_all(
        lambda: supabase.table("standings")
        .select("entity_id, type, round, position, points, wins")
        .eq("season", season)
        .order("id")
    )
    driver_rows = _fetch_all(
        lambda: supabase.table("drivers")
        .select("id, ref, forename, surname")
        .order("id")
    )
    team_rows = (
        supabase.table("constructors")
        .select("id, ref, name")
        .limit(1000)
        .execute()
        .data
    )
    drivers = {d["id"]: d for d in driver_rows}
    teams = {c["id"]: c for c in team_rows}

    by_kind: dict[str, dict[int, list[Entry]]] = {"driver": {}, "constructor": {}}
    for row in standings:
        kind = row.get("type")
        people = drivers if kind == "driver" else teams
        who = people.get(row["entity_id"]) if kind in by_kind else None
        if who is None:
            continue
        name = (
            f"{who.get('forename', '')} {who.get('surname', '')}".strip()
            if kind == "driver"
            else who.get("name") or who["ref"]
        )
        by_kind[kind].setdefault(row["round"], []).append(
            Entry(
                who["ref"],
                name,
                row.get("position"),
                float(row.get("points") or 0),
                row.get("wins"),
            )
        )

    season_races = [r for r in races if r["season"] == season]
    race_rounds = {r["id"]: r["round"] for r in season_races}
    results = _fetch_all(
        lambda: supabase.table("race_results")
        .select(
            "id, race_id, grid, position,"
            " drivers!inner(ref, forename, surname), constructors!inner(ref, name)"
        )
        .in_("race_id", list(race_rounds))
        .order("id")
    )
    finishes = [
        Finish(
            round=race_rounds[row["race_id"]],
            driver_ref=row["drivers"]["ref"],
            driver=_driver_name(row),
            team=row["constructors"]["name"],
            grid=row.get("grid"),
            position=row.get("position"),
        )
        for row in results
        if row["race_id"] in race_rounds
    ]
    return SeasonData(
        season=season,
        schedule=schedule,
        race_names={r["round"]: r["name"] for r in season_races},
        drivers=by_kind["driver"],
        teams=by_kind["constructor"],
        finishes=finishes,
    )


# The calendars of the seasons that ended before the site opened, for their pages only.
# The files next to them are the seasons run here: other parts of the app count a
# season with a file there by its rounds as they come in (app/api/routes/drivers.py)
PAST_SCHEDULES = DATA_DIR / "past"


def _page_schedule(season: int) -> list[RoundSchedule]:
    return load_schedule(season) or load_schedule(season, PAST_SCHEDULES)


def generate_season_pages(
    supabase: Client,
    schedule_for: Callable[[int], list[RoundSchedule]] = _page_schedule,
) -> int:
    """Write seasons/<year>-season.md for each season the page can be told for:
    one with a schedule file (its sprints count in the points left) and the
    drivers' standings stored after every round (see season_story.season_page)."""
    out_dir = KNOWLEDGE_DIR / "seasons"
    races = _all_races(supabase)
    count = 0
    for season in sorted({r["season"] for r in races}):
        schedule = schedule_for(season)
        if not schedule:
            continue
        page = season_page(_season_data(supabase, season, races, schedule))
        if page is None:
            logger.warning(
                "No season page for %d: a round's standings are missing", season
            )
            continue
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / f"{season}-season.md").write_text(page, encoding="utf-8")
        count += 1
    logger.info("  Generated %d season pages", count)
    return count


def generate_all(supabase: Client) -> dict[str, int]:
    """Generate all knowledge documents."""
    results = {}

    logger.info("Generating driver profiles...")
    results["drivers"] = generate_driver_profiles(supabase)

    logger.info("Generating team profiles...")
    results["teams"] = generate_team_profiles(supabase)

    logger.info("Generating race summaries...")
    results["races"] = generate_race_summaries(supabase)

    logger.info("Generating season pages...")
    results["seasons"] = generate_season_pages(supabase)

    logger.info("Generating circuit records...")
    results["records"] = write_circuit_records(KNOWLEDGE_DIR)

    total = sum(results.values())
    logger.info(
        "Total generated: %d docs (%d drivers, %d teams, %d races, %d seasons, "
        "%d circuits)",
        total,
        results["drivers"],
        results["teams"],
        results["races"],
        results["seasons"],
        results["records"],
    )
    return results
