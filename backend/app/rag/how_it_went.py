"""A question from any page about how one race went gets that race's laps.

A race's report has only its grid and its result, so "How did Verstappen win the Abu
Dhabi Grand Prix from fourth?" asked on the homepage used to be told the report doesn't
say how. The laps are a third of a prompt, so they come only with a question that is
about one race and asks how it went. A wording missed here is answered as before.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from app.rag.race_calendar import season_rounds
from app.replay.digest import (
    RaceLaps,
    load_race_laps,
    race_names,
    seasons_with_laps,
)
from app.schedule import PAST_SCHEDULES

# How a race went, not only who won it
_HOW = re.compile(
    r"\b(?:how (?:did|was|come)"
    r"|how \w+ (?:\w+ ){0,3}(?:won|wins?|finished|got|lost|beat|came)"
    r"|what happened|why|when did|where did|which lap|laps?|led|lead(?:er|ing)?"
    r"|pit|pits|pitted|stops?|stopped|stints?|t[iy]res?|strateg\w+|overt\w+"
    r"|pass(?:ed|es)?|safety car|red flag|restart|lost|gained|climb\w*|comeback"
    r"|from (?:last|the back|\d+(?:st|nd|rd|th)|\w+th|pole))\b"
)
_A_RACE = re.compile(r"\b(?:grand prix|race)\b")
# The laps are the Grand Prix's, never a sprint's or qualifying's. A pole is taken in
# qualifying, but "won from pole" and "won after taking pole" are the race
_NOT_THE_RACE = re.compile(
    r"\b(?:sprint|quali|qualif\w+|practice|q[123]|fp[123]"
    r"|(?<!after )(?<!despite )"
    r"(?:tak(?:e|en|ing)|took|get|got|getting|win|won|winning|claim\w*|grab\w*"
    r"|secur\w*|earn\w*|snatch\w*|set|miss\w*|lose|losing|lost)"
    r" (?:(?!from |on |off |starting )\w+ ){0,2}pole(?! sitter)"
    r"|to pole(?! sitter)|end(?:ed)? up on pole|pole (?:position )?(?:lap|time))\b"
)
# More than one race: "the other Silverstone race", "when did Ferrari last win it", or
# two years, one of them written or "last year"
_MANY = re.compile(
    r"\b(?:races|grands prix|(?:other|another|both) (?:\w+ ){0,2}(?:race|grand prix)"
    r"|(?<!from )(?<!started )(?<!starting )last"
    r" (?:win|won|take|took|lead|led|finish\w*|beat|get|got|had))\b"
)
_YEAR = re.compile(r"\b(?:(?:19|20)\d\d|(?:last|previous|this) (?:year|season))\b")
# A race that has been run. "What tyres work best at the Monaco Grand Prix?" is about
# every one of them
_IT_WAS = re.compile(
    r"\b(?:did|didn|was|wasn|were|had|happened|won|led|lost|gained|finished|got|beat"
    r"|came|went|passed|overtook|stopped|pitted|ran|started|made|used|took|fell"
    r"|dropped|climbed|decided)\b"
)


@dataclass(frozen=True)
class AskedRace:
    """The race a question is about, as the linker read it."""

    season: int
    circuit: str
    # The question names no year, and the season is the linker's: its latest race
    latest: bool
    # The question names a driver
    driver: bool
    # Every circuit linked to it, and those its own words name: the classifier files
    # "the Spanish Grand Prix" under Barcelona, which the question never says
    circuits: frozenset[str] = frozenset()
    said: frozenset[str] = frozenset()


def asked_race(linked: dict) -> AskedRace | None:
    """The race a question the linker has read is about: its filter is a circuit and a
    season. None for any other question, and for a season that's only the classifier's
    guess ("How did Verstappen win at Monza?", which he has done three times)."""
    wanted = linked["metadata_filter"]
    season, circuit = wanted.get("season"), wanted.get("circuit_ref")
    latest = linked["latest_race"]
    if not season or not circuit or (linked["circuit_records"] and not latest):
        return None
    return AskedRace(
        season=season,
        circuit=circuit,
        latest=latest,
        driver=bool(linked["entities"]["drivers"]),
        circuits=frozenset(linked["entities"]["circuits"]),
        said=frozenset(linked["circuits_said"]),
    )


def _plain(text: str) -> str:
    """Lower case, no accents, one space between words, "gp" written out."""
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-z0-9]+", " ", text.lower())
    return re.sub(r"\bgp\b", "grand prix", text)


def _title(name: str) -> str:
    """A race's name without its "Grand Prix" and what follows; "" for any other."""
    title, words, _rest = _plain(name).partition(" grand prix")
    return title if words else ""


def _named(question: str) -> dict[str, dict[int, int]]:
    """Every race name in the question, with its round in each season that had one: the
    seasons in the data, since the asked one can be any number a model gave. "Bahrain
    Grand Prix in Malaysia" goes by "Bahrain Grand Prix", and "the Styrian and Austrian
    Grand Prix" is two names."""
    found: dict[str, dict[int, int]] = {}
    for season in seasons_with_laps():
        for rnd, name in race_names(season).items():
            title = _title(name)
            if title and re.search(
                rf"\b{re.escape(title)} (?:(?:and|or) (?:\w+ ){{1,4}})?grand prix\b",
                question,
            ):
                found.setdefault(title, {})[season] = rnd
    return found


def _calendar(season: int) -> dict[int, str]:
    """The circuit of each of a season's rounds."""
    rounds = season_rounds(season) or season_rounds(season, PAST_SCHEDULES)
    return {r.round: r.circuit_ref for r in rounds}


def _which(question: str, race: AskedRace) -> tuple[int, int] | None:
    """The race as (season, round), by its name first: a circuit alone can mislead.
    2026's Spanish Grand Prix was in Madrid and Barcelona had a race of its own;
    2026's Bahrain Grand Prix was at Sepang; Silverstone had two races in 2020."""
    if not (race.driver or _A_RACE.search(question)):
        # About the track: "Why is Suzuka hard on tyres for the 2026 cars?"
        return None
    if _MANY.search(question) or len(set(_YEAR.findall(question))) > 1:
        return None
    if race.latest and not _IT_WAS.search(question):
        return None
    named = _named(question)
    if len(named) > 1:
        return None
    rounds = next(iter(named.values()), {})
    season = race.season
    if race.latest and rounds:
        # The latest race of that name, wherever it was run. One that's gone counts when
        # it was a circuit's second race that year, as 2020's Sakhir Grand Prix was
        # Bahrain's: "Mexican Grand Prix" is only an old name for the one there now
        newest = max(rounds)
        there = list(_calendar(newest).values()).count(race.circuit)
        if newest >= season or there > 1:
            season = newest
    if season in rounds:
        # Its name stands for one circuit, and it may have been run at another ("the
        # 2026 Bahrain Grand Prix at Sepang"). The first is another race's only when the
        # question says it and it had a race that season, as "the 2026 Spanish Grand
        # Prix in Madrid, and Barcelona's" does
        calendar = _calendar(season)
        ran_at = [_calendar(year).get(rnd) for year, rnd in rounds.items()]
        usual = max(ran_at, key=ran_at.count)
        own = {calendar.get(rounds[season])}
        theirs = [r for r in calendar if calendar[r] == usual]
        titles = [_title(race_names(season).get(r, "")) for r in theirs]
        says_it = usual in race.said or any(
            title and re.search(rf"\b{re.escape(title)}\b", question)
            for title in titles
        )
        if not (theirs and says_it):
            own.add(usual)
        if not race.said <= own or (
            len(race.circuits) > 1 and not race.circuits <= own
        ):
            return None
        return season, rounds[season]
    here = [rnd for rnd, ref in _calendar(season).items() if ref == race.circuit]
    if len(race.circuits) > 1 or not race.said <= {race.circuit}:
        return None
    return (season, here[0]) if len(here) == 1 else None


def laps_for(question: str, race: AskedRace | None) -> RaceLaps | None:
    """The laps of the race a question is about, when it asks how the race went.

    Reads files, so call it off the event loop.
    """
    asked = _plain(question)
    if race is None or not _HOW.search(asked) or _NOT_THE_RACE.search(asked):
        return None
    which = _which(asked, race)
    return load_race_laps(*which) if which else None
