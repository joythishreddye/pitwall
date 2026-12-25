"""A race's lap facts as plain text for the answer model, kept to about 1,500 tokens."""

from __future__ import annotations

from app.replay.digest import DriverLaps, RaceLaps

# The block is mostly short numbers, at about 2.3 characters a token
MAX_CHARS = 3600

# How much detail to try, most first, until the block fits: the lap step between places,
# the places won or lost in one lap that always show, and how many drivers get gaps.
# Drivers below the top ten get twice the step.
_DETAIL = (
    (5, 2, 4),
    (5, 3, 3),
    (10, 3, 3),
    (10, 4, 2),
    (15, 5, 2),
    (20, 6, 2),
    (30, 9, 2),
)

_INTRO = """\
Lap facts of the {season} {race}, from its timing data. They show how the race \
unfolded, so use them, beside the report, for who led, places, gaps, stops and \
stoppages. Places are lap:place at the end of a lap ("5-20:3" is 3rd from lap 5 to \
20); between laps that aren't shown a place may have changed, and later penalties can \
change the result. (+s) is the gap to the leader in seconds. Tyres: S soft, M medium, \
H hard, I intermediate, W wet; "28 M>H" is a stop on lap 28, mediums to hards."""

_LIMITS = """\
What these facts don't say: why anything happened. They hold no reason for a stop, a \
stoppage, a retirement or a lost place, and a place gained isn't always an overtake. \
Give no reason unless the context states it: say the lap data doesn't show why."""


def _ordinal(n: int) -> str:
    if 10 <= n % 100 <= 20:
        return f"{n}th"
    return f"{n}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th') }"


def _span(first: int, last: int) -> str:
    return f"lap {first}" if first == last else f"laps {first}-{last}"


def leaders_line(race: RaceLaps) -> str:
    """Who led which laps, in order."""
    runs = ", ".join(f"{r.code} {_span(r.first, r.last)}" for r in race.leaders)
    return f"Led: {runs}."


def stoppages_line(race: RaceLaps) -> str:
    """The safety car, virtual safety car and red flag periods."""
    kinds = (
        ("Safety car", race.safety_car),
        ("Virtual safety car", race.virtual_safety_car),
        ("Red flag (race stopped, then restarted)", race.red_flag),
    )
    parts = [
        f"{name}: {', '.join(_span(a, b) for a, b in periods)}."
        for name, periods in kinds
        if periods
    ]
    return " ".join(parts) or "No safety car and no red flag."


def _result(race: RaceLaps, d: DriverLaps) -> str:
    if d.status == "Did not start":
        return "did not start"
    if d.status == "Finished":
        text = f"finished {_ordinal(d.finish)}"
    elif d.status == "Lapped":
        down = race.laps - d.laps
        text = f"finished {_ordinal(d.finish)}, {down} lap{'s' * (down != 1)} down"
    else:
        text = f"{d.status.lower()} after {d.laps} lap{'s' * (d.laps != 1)}"
    if d.added and d.place:
        text += f" ({_ordinal(d.place[-1])} on the road, then {d.added:g} s added)"
    return text


def _stops(d: DriverLaps) -> str:
    out = []
    for s in d.stops:
        tyres = f"{s.before or '?'}>{s.after}" if s.after else "no tyre change known"
        out.append(f"{s.lap} {tyres}{' (red flag)' if s.red_flag else ''}")
    return "stops " + ", ".join(out) if out else "no stops"


def _places(d: DriverLaps, step: int, jump: int, gaps: bool) -> str:
    last = len(d.place)
    laps = {1, last, *range(step, last, step)}
    before = d.grid or d.place[0]
    for lap, place in enumerate(d.place, start=1):
        if abs(place - before) >= jump:
            laps |= {lap - 1, lap} - {0}
        before = place
    runs: list[tuple[int, int, str]] = []  # first lap, last lap, what to show
    for lap in sorted(laps):
        gap = d.gap[lap - 1] if gaps else None
        shown = f"{d.place[lap - 1]}{f'(+{gap})' if gap else ''}"
        first, end, before = runs[-1] if runs else (0, 0, "")
        if shown == before and len(set(d.place[end - 1 : lap])) == 1:
            runs[-1] = (first, lap, shown)  # held on every lap in between
        else:
            runs.append((lap, lap, shown))
    return " ".join(f"{a}:{s}" if a == b else f"{a}-{b}:{s}" for a, b, s in runs)


def _driver(race: RaceLaps, d: DriverLaps, step: int, jump: int, gaps: bool) -> str:
    grid = f"grid {d.grid}" if d.grid else "pit lane start"
    line = f"{d.code} {d.last}: {grid}, {_result(race, d)}"
    if not d.place:
        return line
    places = _places(d, step, jump, gaps)
    return f"{line}; {_stops(d)}; places {places}"


def race_facts(race: RaceLaps, max_chars: int = MAX_CHARS) -> str:
    """The facts block for one race: who led, the stoppages, and a line a driver, with
    as much lap detail as fits in ``max_chars``."""
    text = ""
    for step, jump, with_gaps in _DETAIL:
        text = "\n".join(
            [
                _INTRO.format(season=race.season, race=race.race),
                f"{race.laps} laps. {leaders_line(race)}",
                stoppages_line(race),
                *(
                    _driver(race, d, step * (1 + (i >= 10)), jump, i < with_gaps)
                    for i, d in enumerate(race.drivers)
                ),
                _LIMITS,
            ]
        )
        if len(text) <= max_chars:
            break
    return text
