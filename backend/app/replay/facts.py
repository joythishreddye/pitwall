"""A race's lap facts as plain text for the answer model, kept to about 1,500 tokens.

The drivers a question names get their race in words; every other driver gets a line. In
words, because a small model misread a table of laps and places (12th on lap 5, written
5:12, came back as "5th by lap 5").
"""

from __future__ import annotations

import re
import unicodedata

from app.race_status import DID_NOT_START
from app.replay.digest import DriverLaps, RaceLaps, Stop

MAX_CHARS = 6200

# How much detail to try, most first, until the block fits: the lap step between places,
# and the places won or lost in one lap that always show. The last keeps lap 1 and the
# stops' own laps
_DETAIL = ((10, 3), (15, 4), (20, 6), (30, 9), (100, 30))

# Drivers whose race is told in words, at most
_TOLD = 3

# Most times two drivers can swap places and have each told in words
_SWAPS_TOLD = 7

_INTRO = """\
Lap facts of the {season} {race}, from its timing data. They show how the race \
unfolded, so use them, beside the report, for who led, places, gaps, stops and \
stoppages. Every place and gap is at the end of the lap it's given for. Between two \
laps shown, a place may have changed. Only 1st is the lead."""

_LIMITS = """\
How to answer from these facts:
- In 2 or 3 plain sentences, with only the two or three laps and numbers that answer \
the question. Never list places lap by lap, and don't say where the facts come from.
- "How did they win" asks what happened: tell it and stop. No closing remark on what \
it shows or on what the data leaves out.
- They hold no reason for a stop, a stoppage, a retirement or a lost place, and a \
place gained isn't always an overtake. Give no reason unless the context states it, \
and never credit pace, a strategy or a tyre. Only when the reader asks why, say in a \
few words that the timing data doesn't show it."""

_TYRES = {
    "S": "softs",
    "M": "mediums",
    "H": "hards",
    "I": "intermediates",
    "W": "wets",
}


def _ordinal(n: int) -> str:
    if 10 <= n % 100 <= 20:
        return f"{n}th"
    return f"{n}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th') }"


def _span(first: int, last: int) -> str:
    return f"lap {first}" if first == last else f"laps {first}-{last}"


def _laps(n: int) -> str:
    return f"{n} lap{'s' * (n != 1)}"


def _and(parts: list[str]) -> str:
    return " and ".join([", ".join(parts[:-1]), parts[-1]] if parts[1:] else parts)


def stops_known(race: RaceLaps) -> bool:
    """Whether the race's stops are known: nobody's means the source has none."""
    return any(d.stops for d in race.drivers)


def _stop_that_cost_the_place(old: DriverLaps, lap: int) -> Stop | None:
    """The stop that handed a place, or the lead, to another on ``lap``. The whole
    field through the pit lane cost nobody a place."""
    return next(
        (s for s in old.stops if s.lap in (lap - 1, lap) and s.through != "field"),
        None,
    )


def _stopped_on(race: RaceLaps, lap: int) -> bool:
    """Whether a red flag had the race stopped: places change then without a pass."""
    return any(first <= lap <= last for first, last in race.red_flag)


def _led_from_the_pit_lane(race: RaceLaps, i: int) -> bool:
    """Whether the i-th leader was first over the line in the pit lane. The line runs
    across it too, and the leader was slowed on the track: by a safety car, or on the
    grid (Malaysia 2026)."""
    if i == 0:
        return False
    by = {d.code: d for d in race.drivers}
    run, old = race.leaders[i], by[race.leaders[i - 1].code]
    if len(old.place) < run.first or _stop_that_cost_the_place(old, run.first):
        return False
    return any(
        s.lap == run.first and not s.red_flag and s.through != "field"
        for s in by[run.code].stops
    )


def leaders_line(race: RaceLaps) -> str:
    """Who led, and how each change of lead came about."""
    by = {d.code: d for d in race.drivers}
    out = []
    for i, run in enumerate(race.leaders):
        name = by[run.code].last
        if i == 0:
            whole = run.last == race.laps
            out.append(
                f"{name} led {'every lap' if whole else _span(run.first, run.last)}."
            )
            continue
        if run.last == race.laps:
            held = "led to the finish"
        elif run.last == run.first:
            held = "led only that lap"
        else:
            held = f"led to lap {run.last}"
        old = by[race.leaders[i - 1].code]
        if len(old.place) < run.first:
            how = f"took the lead on lap {run.first}, when {old.last} was out,"
        elif (stop := _stop_that_cost_the_place(old, run.first)) and not stop.red_flag:
            did = "went through the pit lane" if _passed(stop) else "stopped"
            how = f"took the lead on lap {run.first}, when {old.last} {did},"
        elif _led_from_the_pit_lane(race, i):
            how = f"was first over the line on lap {run.first}, in the pit lane,"
        elif stops_known(race) and not stop and not _stopped_on(race, run.first):
            how = f"went past {old.last} into the lead on lap {run.first}"
        else:
            how = f"took the lead from {old.last} on lap {run.first}"
        out.append(f"{name} {how} and {held}.")
    return " ".join(out)


def last_lead_line(race: RaceLaps) -> str:
    """The lead's last change of hands, or that it never changed."""
    if len(race.leaders) < 2:
        return "The lead never changed after lap 1."
    by = {d.code: d for d in race.drivers}
    old, new = race.leaders[-2:]
    return (
        f"The lead changed for the last time on lap {new.first}, from "
        f"{by[old.code].last} to {by[new.code].last}."
    )


def _leads(race: RaceLaps, d: DriverLaps) -> str:
    """When one driver took the lead and lost it, and to whom."""
    by = {x.code: x for x in race.drivers}
    out = []
    for i, run in enumerate(race.leaders):
        if run.code != d.code:
            continue
        led = f"Led {_span(run.first, run.last)}"
        if _led_from_the_pit_lane(race, i):
            held = "that lap" if run.last == run.first else f"to lap {run.last}"
            led = (
                f"First over the line on lap {run.first}, in the pit lane, "
                f"so led {held}"
            )
        if i + 1 == len(race.leaders):
            out.append(f"{led}, to the finish.")
            continue
        to = race.leaders[i + 1]
        again = any(r.code == d.code for r in race.leaders[i + 1 :])
        how = ""
        if _led_from_the_pit_lane(race, i + 1):
            how = ", first over the line in the pit lane,"
        out.append(
            f"{led}, then lost the lead to {by[to.code].last}{how} on lap {to.first}"
            f"{'' if again else ' for good'}."
        )
    return " ".join(out)


def stoppages_line(race: RaceLaps) -> str:
    """The safety car, virtual safety car and red flag periods."""
    if not race.race_control:
        if not race.red_flag:
            return "Whether there was a safety car or a red flag isn't known."
        spans = _and([_span(a, b) for a, b in race.red_flag])
        return (
            f"The race was stopped within {spans}, when nearly every car took over ten "
            "minutes for a lap. Whether there was a safety car isn't known."
        )
    kinds = (
        ("Safety car", race.safety_car),
        ("Virtual safety car", race.virtual_safety_car),
    )
    parts = [
        f"{name}: {', '.join(_span(a, b) for a, b in periods)}."
        for name, periods in kinds
        if periods
    ]
    parts += [
        f"Red flag: race stopped on lap {a}"
        + (f", running again after lap {b}." if b < race.laps else ".")
        for a, b in race.red_flag
    ]
    if race.start_held is not None:
        parts.append(
            f"A red flag before the first lap held up the start for {race.start_held} "
            "minutes."
        )
    return " ".join(parts) or "No safety car and no red flag."


def _movers(race: RaceLaps, at_least: int = 5) -> list[DriverLaps]:
    """The drivers who finished that many places ahead of where they started, the most
    first; a tie keeps the finishing order. A start from the pit lane is behind every
    car on the grid."""
    start = {d.code: d.grid for d in race.drivers if d.grid}
    pits = [d.code for d in race.drivers if not d.grid]
    start |= {code: i for i, code in enumerate(pits, start=len(start) + 1)}
    up = [
        d
        for d in race.drivers
        if d.took_flag
        and d.status in ("Finished", "Lapped")
        and start[d.code] - d.finish >= at_least
    ]
    return sorted(up, key=lambda d: d.finish - start[d.code])


def movers_line(race: RaceLaps) -> str:
    """The three who gained the most places from the start to the finish."""
    up = [
        f"{d.last} {_ordinal(d.grid) if d.grid else 'pit lane'} to {_ordinal(d.finish)}"
        for d in _movers(race)
    ]
    if not up:
        return "Nobody finished five or more places up on the grid."
    return f"Most places gained, grid to finish: {', '.join(up[:3])}."


def _start(d: DriverLaps) -> str:
    return f"started {_ordinal(d.grid)}" if d.grid else "started from the pit lane"


def _result(race: RaceLaps, d: DriverLaps) -> str:
    if not d.place and d.status in DID_NOT_START:
        return "did not start"
    if d.status in ("Finished", "Lapped") and not d.took_flag:
        # Classified for driving nine tenths of the race, but it never finished
        return (
            f"was out after {_laps(len(d.place))}, classified {_ordinal(d.finish)} for "
            "the distance driven"
        )
    if d.status == "Disqualified" and d.took_flag:
        return f"crossed the line {_ordinal(d.place[-1])}, then was disqualified"
    if d.status == "Finished":
        text = f"finished {_ordinal(d.finish)}"
        behind = d.gap[-1] if d.gap else None
        if behind and behind >= 0.05:
            text += f", {behind:.1f} s behind the winner"
        elif d is race.drivers[0] and len(race.drivers) > 1:
            second = race.drivers[1]
            ahead = second.gap[-1] if second.gap else None
            if ahead and ahead >= 0.05 and second.status == "Finished":
                text += f", {ahead:.1f} s ahead of {second.last}"
    elif d.status == "Lapped":
        text = f"finished {_ordinal(d.finish)}, {_laps(race.laps - d.laps)} down"
    else:
        # The laps driven: a disqualified car is credited with none
        text = f"{d.status.lower()} after {_laps(len(d.place))}"
    if d.added and d.place:
        text += f" ({_ordinal(d.place[-1])} on the road, then {d.added:g} s added)"
    return text


def _tyres(s: Stop) -> str:
    if s.same_tyres:
        return "on the same tyres"
    new = _TYRES.get(s.after or "", "")
    old = _TYRES.get(s.before or "", "")
    if not new:
        return ""
    return f"new {new}" if old in ("", new) else f"{old} to {new}"


def _passed(s: Stop) -> bool:
    """Whether a car only came through: with the whole field behind the safety car, soon
    out again on the tyres it came in on, or quicker than a stop takes. The data doesn't
    say if that last was a penalty or a quick repair."""
    return (s.same_tyres or s.through is not None) and s.minutes is None


def pit_stops(d: DriverLaps) -> list[Stop]:
    """The stops made while the race ran: tyres changed, or a long time in the pits."""
    return [s for s in d.stops if not s.red_flag and not _passed(s)]


def _stops(d: DriverLaps) -> str:
    """The pit stops in a few words, without the tyres changed under a red flag."""
    pits = [f"lap {s.lap}{f' ({t})' if (t := _tyres(s)) else ''}" for s in pit_stops(d)]
    if pits:
        return f"pit stop{'s' * (len(pits) > 1)} on {_and(pits)}"
    return "no change of tyres" if _kept(d) else "no pit stop"


def _kept(d: DriverLaps) -> bool:
    """Whether a driver came through the pit lane, and never on to other tyres: not
    under a red flag either (Lindblad, Monaco 2026)."""
    return bool(d.stops) and all(s.same_tyres for s in d.stops)


def _place(d: DriverLaps, lap: int) -> str:
    return "" if lap > len(d.place) or lap < 1 else _ordinal(d.place[lap - 1])


def _told(race: RaceLaps, d: DriverLaps, step: int, jump: int) -> str:
    """One driver's race in words: the result, laps led, stops, places on the way."""
    if not d.place:
        return f"{d.name} {_result(race, d)}."
    out = [f"{d.name}'s race: {_start(d)}, {_result(race, d)}."]
    if led := _leads(race, d):
        out.append(led)
    for s in d.stops:
        tyres = _tyres(s)
        if s.red_flag:
            if tyres and not s.same_tyres:
                out.append(
                    f"Tyres changed while the race was stopped on lap {s.lap}, "
                    f"which isn't a pit stop: {tyres}."
                )
            continue
        if _passed(s):
            how = (
                "with the whole field"
                if s.through == "field"
                else "on the same tyres"
                if s.same_tyres
                else "quicker than a stop takes"
            )
            out.append(f"Went through the pit lane on lap {s.lap}, {how}.")
            continue
        text = f"Pit stop on lap {s.lap}{f', {tyres}' if tyres else ''}"
        if s.minutes:
            text += f", {s.minutes} minute{'s' * (s.minutes != 1)} in the pit lane"
        before, after = _place(d, s.lap - 1), _place(d, s.lap + 1)
        if before and after:
            text += f": {before} on lap {s.lap - 1}, {after} on lap {s.lap + 1}"
        out.append(text + ".")
    if not pit_stops(d) and stops_known(race) and d.stops_listed:
        out.append("No change of tyres." if _kept(d) else "No pit stop.")

    last = len(d.place)
    laps = {1, *range(step, last, step)}
    before_place = d.grid or d.place[0]
    for lap, place in enumerate(d.place, start=1):
        if abs(place - before_place) >= jump:
            laps |= {lap - 1, lap} - {0}
        before_place = place
    shown = []
    for lap in sorted(laps):
        if d.place[lap - 1] == 1:
            continue  # said by the laps led
        gap = d.gap[lap - 1]
        behind = f", {gap:.1f} s off the lead" if gap and gap >= 0.05 else ""
        shown.append(f"{_place(d, lap)} on lap {lap}{behind}")
    if shown:
        out.append(f"On the way: {'; '.join(shown)}.")
    return " ".join(out)


def _got_ahead(race: RaceLaps, d: DriverLaps, other: DriverLaps, lap: int) -> str:
    """How one driver got ahead of another. "Went past" only where the data shows it:
    neither car near the pits, both cars' stops known, and the race not stopped."""
    ahead = f"got ahead of {other.last}"
    if _stopped_on(race, lap):
        return ahead
    lost = _stop_that_cost_the_place(other, lap)
    own = [s for s in d.stops if lost and s.lap == lost.lap]
    if lost and own and lost.minutes and not any(s.minutes for s in own):
        return f"{ahead}, whose stop took longer"
    if lost and (lost.red_flag or own):
        return ahead  # both were in the pits that lap, so it cost the other nothing
    if lost:
        did = "gone through the pit lane" if _passed(lost) else "stopped"
        return f"{ahead}, who had {did}"
    if any(s.lap == lap and not s.red_flag and s.through != "field" for s in d.stops):
        return f"was ahead of {other.last} over the line, in the pit lane"
    near = any(s.lap in (lap - 1, lap) for x in (d, other) for s in x.stops)
    known = stops_known(race) and d.stops_listed and other.stops_listed
    return ahead if near or not known else f"went past {other.last}"


def _pair(race: RaceLaps, a: DriverLaps, b: DriverLaps) -> str:
    """Where one driver ran ahead of another, and how close they were."""
    both = range(1, min(len(a.place), len(b.place)) + 1)
    if not both:
        return ""
    # Who was ahead, one spell after another, and the lap each began
    spells: list[tuple[DriverLaps, int]] = []
    for lap in both:
        first, other = (a, b) if a.place[lap - 1] < b.place[lap - 1] else (b, a)
        if not spells or spells[-1][0] is not first:
            spells.append((first, lap))
    began = spells[0][0]
    behind = b if began is a else a
    if len(spells) == 1:
        text = (
            f"{began.last} was ahead of {behind.last} on every lap both ran "
            f"({_place(began, 1)} on lap 1, {_place(began, len(both))} on "
            f"lap {len(both)})."
        )
    elif len(spells) <= _SWAPS_TOLD:
        # Each change as it happened, with both places: third ahead of fourth isn't the
        # race's lead, and a list of laps was read as no change at all
        out = [
            f"On lap 1 {began.last} was ahead of {behind.last}: {began.last} "
            f"{_place(began, 1)}, {behind.last} {_place(behind, 1)}."
        ]
        for d, lap in spells[1:]:
            other = b if d is a else a
            out.append(
                f"On lap {lap} {d.last} {_got_ahead(race, d, other, lap)}: {d.last} "
                f"{_place(d, lap)}, {other.last} {_place(other, lap)}."
            )
        text = " ".join(
            [*out, f"{spells[-1][0].last} stayed ahead to lap {len(both)}."]
        )
    else:
        told = "; ".join(f"{d.last} from lap {x}, in {_place(d, x)}" for d, x in spells)
        text = f"Which of {a.last} and {b.last} was ahead: {told}, to lap {len(both)}."
    gaps = [
        (round(abs(x - y), 1), lap)
        for lap in both
        if (x := a.gap[lap - 1]) is not None and (y := b.gap[lap - 1]) is not None
    ]
    if gaps:
        least, lap = min(gaps)
        text += f" They were closest on lap {lap}, {least:.1f} s apart."
        late = [g for g in gaps if g[1] > race.laps / 2]
        if late and min(late)[1] != lap:
            least, lap = min(late)
            text += (
                f" In the second half they were closest on lap {lap}: {least:.1f} s."
            )
        end, at = gaps[-1]
        if at == race.laps != lap:
            text += f" On lap {at} they were {end:.1f} s apart."
    return text


def _plain(text: str) -> str:
    """Lower case without accents: "Pérez" and "perez" are one name."""
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c)).lower()


def named_drivers(race: RaceLaps, question: str) -> list[DriverLaps]:
    """The race's drivers a question names, by surname, full name or three-letter code
    in capitals, in the order it names them."""
    plain = _plain(question)
    found = []
    for d in race.drivers:
        at = re.search(rf"\b{re.escape(_plain(d.last))}(?:'?s)?\b", plain)
        code = re.search(rf"\b{re.escape(d.code)}\b", question)
        if at or code:
            found.append(((at or code).start(), d))
    return [d for _, d in sorted(found, key=lambda f: f[0])]


def _in_words(race: RaceLaps, question: str) -> list[DriverLaps]:
    """The drivers to tell in words: the ones named, else the first two home and anyone
    who came through half the field."""
    if named := named_drivers(race, question):
        return named[:_TOLD]
    top = race.drivers[:2]
    return (
        top
        + [d for d in _movers(race, at_least=10) if d not in top][: _TOLD - len(top)]
    )


def race_facts(race: RaceLaps, question: str = "", max_chars: int = MAX_CHARS) -> str:
    """The facts block for one race and one question: who led, the stoppages, the
    drivers it's about in words, and a line on every other driver."""
    told = _in_words(race, question)
    pair = _pair(race, *told) if len(told) == 2 else ""
    others = [
        f"- {d.last} {_start(d)}, {_result(race, d)}"
        + (f"; {_stops(d)}" if stops_known(race) and d.stops_listed else "")
        if d.place
        else f"- {d.last} {_result(race, d)}"
        for d in race.drivers
        if d not in told
    ]
    text = ""
    for step, jump in _DETAIL:
        text = "\n".join(
            [
                _INTRO.format(season=race.season, race=race.race),
                f"{race.laps} laps. {leaders_line(race)}",
                stoppages_line(race),
                movers_line(race),
                *(_told(race, d, step, jump) for d in told),
                *filter(None, [pair]),
                "The other drivers:",
                *others,
                _LIMITS,
            ]
        )
        if len(text) <= max_chars:
            break
    return text
