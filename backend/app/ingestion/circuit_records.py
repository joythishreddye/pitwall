"""A page per circuit on how its Grands Prix have gone since 2018: who won, whether the
driver who started first did, how far cars moved, stops, stoppages and margins.

The chat reads five passages a question, and a circuit has up to eleven race pages, so
"Who has won the most at Monza?" or "Does pole matter at Monaco?" can't be answered from
them. Everything here is counted from the races' lap facts (app/data/race_laps), and the
retirements from the race pages, so no database is read.
"""

from __future__ import annotations

import logging
import re
import statistics
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from app.replay.digest import RaceLaps, load_race_laps
from app.replay.facts import pit_stops, stops_known

logger = logging.getLogger(__name__)

# With one race there's nothing to count: that race's own page says it all, and a second
# page about it only pushed it down the chat's list
_PAGE_FROM = 2
# A circuit's average is only set beside the others' from this many races
_ENOUGH = 3
# A race this short was called off (Belgium 2021 counted one lap): it has a winner, but
# nothing to average
_CALLED_OFF = 10
# How many circuits at each end of that list are called out for it
_EXTREMES = 5
_RACE_PAGE = re.compile(r"(\d{4})-r(\d+)-(.+)")
_CIRCUIT_LINE = re.compile(r"^\*\*Circuit:\*\* (.+)$", re.M)
_RETIREMENTS = "### Retirements/DNFs"
_NUMBERS = "no one two three four five six seven eight nine ten".split()


@dataclass(frozen=True)
class Circuit:
    ref: str
    name: str
    races: Sequence[RaceLaps]  # oldest first
    # Cars that retired from each, as its own page lists them. The lap facts call a car
    # that stopped near the end and was still classified a finisher
    retired: Mapping[tuple[int, int], int] = field(default_factory=dict)


def _ordinal(n: int) -> str:
    if 10 <= n % 100 <= 20:
        return f"{n}th"
    return f"{n}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th') }"


def _count(n: int) -> str:
    return _NUMBERS[n] if n < len(_NUMBERS) else str(n)


def _of(n: int, total: int) -> str:
    """How many of the races: "none of the 4 races", "both races", "all 5 races"."""
    if n == total:
        return "both races" if n == 2 else f"all {n} races"
    return f"{n or 'none'} of the {total} races"


def _join(parts: Sequence[str]) -> str:
    return parts[0] if len(parts) == 1 else f"{', '.join(parts[:-1])} and {parts[-1]}"


def _years(races: Sequence[RaceLaps]) -> str:
    """The seasons of these races, in order; a season with two of them says so."""
    counts = Counter(r.season for r in races)
    return _join([str(y) if n == 1 else f"{y} twice" for y, n in counts.items()])


def _span(races: Sequence[RaceLaps]) -> str:
    """The years the page counts. It names the last one, so a page that waits for a new
    race's laps stays true for the years it says."""
    return f"from 2018 to {races[-1].season}"


def _run(races: Sequence[RaceLaps]) -> list[RaceLaps]:
    """The races that ran far enough to count in an average."""
    return [r for r in races if r.laps >= _CALLED_OFF]


def _event(race: RaceLaps) -> str:
    return f"{race.season} {race.race}"


def _margin(race: RaceLaps) -> float | None:
    """How far the winner finished ahead of the second car in the official result, with
    any seconds the stewards added (Canada 2019); None when either was moved out of its
    place or lapped."""
    first, second = race.drivers[0], race.drivers[1]
    if second.status != "Finished" or not second.gap or not second.gap[-1]:
        return None
    return second.gap[-1] if first.status == "Finished" else None


def moved(races: Sequence[RaceLaps]) -> float | None:
    """How many places from its start a car finished, on average, counting only the cars
    that took the flag, so a retirement ahead isn't a place gained."""
    places = []
    for race in _run(races):
        home = [
            d
            for d in race.drivers
            if d.took_flag and d.grid > 0 and d.status != "Disqualified"
        ]
        start = {d.code: n for n, d in enumerate(sorted(home, key=lambda d: d.grid))}
        places += [abs(start[d.code] - n) for n, d in enumerate(home)]
    return statistics.mean(places) if places else None


def _winners(circuit: Circuit) -> str:
    races = circuit.races
    won: dict[str, list[RaceLaps]] = {}
    for race in races:
        won.setdefault(race.drivers[0].name, []).append(race)
    most = max(len(wins) for wins in won.values())
    leaders = [name for name, wins in won.items() if len(wins) == most]
    n = len(races)
    md = f"## Who has won at {circuit.name} since 2018\n\n"
    events = _join(list(dict.fromkeys(r.race for r in races)))
    md += f"{_count(n).capitalize()} Grands Prix were run here {_span(races)}, all "
    md += f"counted: the {events}. "
    times = "twice" if most == 2 else f"{_count(most)} times"
    if most == 1:
        md += "Nobody has won more than one of them.\n"
    elif len(leaders) == 1:
        md += f"{leaders[0]} has won the most: {times} "
        md += f"({_years(won[leaders[0]])}).\n"
    else:
        md += f"{_join(leaders)} have won the most, {times} each.\n"
    md += "\n"
    for race in reversed(races):
        first, second = race.drivers[0], race.drivers[1]
        start = "the pit lane" if first.grid == 0 else _ordinal(first.grid)
        margin = _margin(race)
        by = f", {margin:.1f} s ahead of {second.name}" if margin else ""
        md += f"- {_event(race)}: {first.name}, from {start}{by}\n"
    return md


def _starting_first(circuit: Circuit, everywhere: Mapping[str, float]) -> str:
    races = circuit.races
    n = len(races)
    first = sum(r.drivers[0].grid == 1 for r in races)
    md = f"## Does starting first win at {circuit.name}? How hard is it to pass?\n\n"
    md += f"The driver who started first won {_of(first, n)} here {_span(races)}. "
    back = max(races, key=lambda r: r.drivers[0].grid or 99).drivers[0].grid
    if back != 1:
        those = [r for r in races if r.drivers[0].grid == back]
        md += (
            f"The win{'s' if len(those) > 1 else ''} from furthest back: from "
            f"{_ordinal(back) if back else 'the pit lane'}, "
            f"{_join([f'{r.drivers[0].name} in {r.season}' for r in those])}. "
        )
    here = moved(races)
    if here is not None:
        md += f"A car that finished did so {here:.1f} places from its start on average "
        md += "(among the cars that finished)"
    if here is not None and circuit.ref not in everywhere:
        md += "."
    elif here is not None:
        md += (
            f", against "
            f"{statistics.mean(everywhere.values()):.1f} across the {len(everywhere)} "
            f"circuits with {_count(_ENOUGH)} races or more. "
        )
        order = sorted(everywhere, key=lambda ref: everywhere[ref])
        for ranked, word, so in (
            (
                order,
                "least",
                "cars finish nearer to where they started than at most circuits",
            ),
            (
                order[::-1],
                "most",
                "cars finish further from where they started than at most circuits",
            ),
        ):
            if (place := ranked.index(circuit.ref) + 1) <= _EXTREMES:
                rank = word if place == 1 else f"{_ordinal(place)} {word}"
                md += f"That's the {rank} movement of them: {so}."
    return md.rstrip() + "\n"


def _stops(races: Sequence[RaceLaps]) -> str:
    known = [r for r in races if stops_known(r) and r.drivers[0].stops_listed]
    if not known:
        return ""
    counts = Counter(len(pit_stops(r.drivers[0])) for r in known)
    words = {0: "didn't stop", 1: "stopped once", 2: "stopped twice"}
    told = {k: words.get(k, f"stopped {_count(k)} times") for k in counts}
    if len(counts) > 1:
        parts = [
            f"{told[k]} in {v}"
            for k, v in sorted(counts.items(), key=lambda t: (-t[1], t[0]))
        ]
        text = f"The winner {_join(parts)} of the {len(known)} races"
    elif len(known) > 1:
        text = f"The winner {told[next(iter(counts))]} in {_of(len(known), len(known))}"
    else:
        text = f"The winner {told[next(iter(counts))]}"
    return f"{text} (tyre changes while a race was stopped aren't counted). "


def _race_shape(circuit: Circuit) -> str:
    races = circuit.races
    md = f"## Pit stops, safety cars and finishes at {circuit.name}\n\n"
    md += _stops(races)
    logged = [r for r in races if r.race_control]
    if logged:
        since = logged[0].season
        with_car = [r for r in logged if r.safety_car]
        years = f" ({_years(with_car)})" if with_car else ""
        if len(logged) == 1:
            md += f"The safety car {'came' if with_car else 'did not come'} out in "
            md += f"{since}. "
        else:
            md += f"The safety car came out in {_of(len(with_car), len(logged))} "
            md += f"since {since}{years}. "
        if len(logged) < len(races):
            md += "Earlier safety cars aren't in the data. "
    run = _run(races)
    # A race called off after a few laps ended under one, with no long lap to show it
    stopped = [r for r in races if r.red_flag or r not in run]
    if stopped:
        md += f"A red flag stopped {_of(len(stopped), len(races))} "
        md += f"({_years(stopped)}). "
    if held := [r for r in races if r.start_held is not None]:
        md += f"A red flag held up the start in {_years(held)}. "
    if short := [r for r in races if r not in run]:
        laps = max(r.laps for r in short)
        md += f"Averages leave out {_years(short)}, when only {_count(laps)} "
        md += f"lap{'s' if laps != 1 else ''} counted. "
    out = [circuit.retired.get((r.season, r.round), 0) for r in run]
    md += f"{statistics.mean(out):.1f} cars a race dropped out on average. "
    changes = [len(r.leaders) - 1 for r in run]
    md += f"The lead changed {statistics.mean(changes):.1f} times a race, "
    md += "pit stops included. "
    margins = [(m, r) for r in races if (m := _margin(r)) is not None]
    if len(margins) > 1:
        margins.sort(key=lambda t: t[0])
        (least, close), (widest, far) = margins[0], margins[-1]
        md += (
            f"The closest finish: {close.drivers[0].name} by {least:.1f} s in "
            f"{close.season}. The biggest win: {far.drivers[0].name} by {widest:.1f} s "
            f"in {far.season}."
        )
    return md.rstrip() + "\n"


def circuit_page(circuit: Circuit, everywhere: Mapping[str, float]) -> str:
    """The Markdown page of one circuit. ``everywhere`` holds each circuit's ``moved``,
    for those with enough races."""
    return (
        "---\n"
        "category: circuit_records\n"
        f"circuit_ref: {circuit.ref}\n"
        "knowledge_level: all\n"
        "tags:\n"
        f"  - {circuit.ref}\n"
        "  - records\n"
        "---\n\n"
        f"# {circuit.name}: winners, pole, stops and safety cars since 2018\n\n"
        f"{_winners(circuit)}\n"
        f"{_starting_first(circuit, everywhere)}\n"
        f"{_race_shape(circuit)}"
    )


def read_circuits(race_pages: Path) -> list[Circuit]:
    """Every circuit with race pages and their lap facts, from ``_PAGE_FROM`` races on.
    The pages say where each round was run; the lap facts don't. None while a race's
    laps aren't in yet: a circuit is set beside the others, so all of them wait."""
    found: dict[str, list[RaceLaps]] = {}
    names: dict[str, str] = {}
    retired: dict[tuple[int, int], int] = {}
    waiting = False
    for page in sorted(race_pages.glob("*.md")):
        if not (at := _RACE_PAGE.fullmatch(page.stem)):
            continue
        race = load_race_laps(int(at[1]), int(at[2]))
        if race is None or len(race.drivers) < 2:
            logger.warning("No lap facts for %s: the circuits' pages wait", page.stem)
            waiting = True
            continue
        found.setdefault(at[3], []).append(race)
        text = page.read_text(encoding="utf-8")
        listed = text.partition(_RETIREMENTS)[2].partition("\n#")[0]
        retired[race.season, race.round] = listed.count("\n- ")
        if line := _CIRCUIT_LINE.search(text):
            names[at[3]] = line[1].strip()
    return [
        Circuit(
            ref,
            names.get(ref, ref),
            sorted(races, key=lambda r: (r.season, r.round)),
            retired,
        )
        for ref, races in sorted(found.items())
        if len(races) >= _PAGE_FROM and not waiting
    ]


def write_circuit_records(knowledge: Path) -> int:
    """Write ``records/<circuit>.md`` in the knowledge folder for every circuit."""
    circuits = read_circuits(knowledge / "races")
    everywhere = {
        c.ref: m
        for c in circuits
        if len(c.races) >= _ENOUGH and (m := moved(c.races)) is not None
    }
    out = knowledge / "records"
    out.mkdir(parents=True, exist_ok=True)
    for c in circuits:
        (out / f"{c.ref}.md").write_text(circuit_page(c, everywhere), encoding="utf-8")
    return len(circuits)
