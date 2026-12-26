"""A question from any page about how one race went gets that race's laps.

A race's report has only its grid and its result, so "How did Verstappen win the Abu
Dhabi Grand Prix from fourth?" asked on the homepage used to be told the report doesn't
say how. The laps are a third of a prompt, so they come only with a question that is
about one race and asks how it went. A wording missed here is answered as before.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from app.replay.digest import RaceLaps, load_race_laps, race_names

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
# The laps are the Grand Prix's, never a sprint's or qualifying's
_NOT_THE_RACE = re.compile(r"\b(?:sprint|qualif\w+|practice)\b")


class _Chunk(Protocol):
    metadata: dict


@dataclass(frozen=True)
class AskedRace:
    """What the search knew of the race a question is about."""

    season: int
    # That season's races found at the question's circuit
    here: tuple[int, ...]
    # The question names no year, and the season is the linker's: its latest race
    latest: bool
    # The question names a driver
    driver: bool


def asked_race(
    chunks: Sequence[_Chunk], wanted: dict, *, latest: bool, driver: bool
) -> AskedRace | None:
    """What was found for a question whose filter (``wanted``) is a circuit and a
    season, which is a race's. None for any other question."""
    season, circuit = wanted.get("season"), wanted.get("circuit_ref")
    if not isinstance(season, int) or not circuit:
        return None
    here = {
        chunk.metadata.get("round")
        for chunk in chunks
        if chunk.metadata.get("category") == "race"
        and chunk.metadata.get("season") == season
        and chunk.metadata.get("circuit_ref") == circuit
    }
    rounds = tuple(sorted(r for r in here if isinstance(r, int)))
    return AskedRace(season=season, here=rounds, latest=latest, driver=driver)


def _plain(text: str) -> str:
    """Lower case, no accents, one space between words, "gp" written out."""
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-z0-9]+", " ", text.lower())
    return re.sub(r"\bgp\b", "grand prix", text)


def _named(question: str, season: int) -> set[int]:
    """The season's races whose name is in the question. "Bahrain Grand Prix in
    Malaysia" goes by "Bahrain Grand Prix"."""
    asked = f" {question} "
    found = set()
    for rnd, name in race_names(season).items():
        title, words, _rest = _plain(name).partition(" grand prix")
        if words and f" {title} grand prix " in asked:
            found.add(rnd)
    return found


def _which(question: str, race: AskedRace) -> tuple[int, int] | None:
    """The race as (season, round), by its name first: a circuit alone can mislead.
    2026's Spanish Grand Prix was in Madrid and Barcelona had a race of its own;
    2026's Bahrain Grand Prix was at Sepang; Silverstone had two races in 2020."""
    if not (race.driver or _A_RACE.search(question)):
        # About the track: "Why is Suzuka hard on tyres for the 2026 cars?"
        return None
    season = race.season
    named = _named(question, season)
    if race.latest:
        # The latest race of that name, wherever it was run
        for newer in range(season + 2, season - 1, -1):
            if found := _named(question, newer):
                season, named = newer, found
                break
    if named:
        return (season, named.pop()) if len(named) == 1 else None
    return (race.season, race.here[0]) if len(race.here) == 1 else None


def laps_for(question: str, race: AskedRace | None) -> RaceLaps | None:
    """The laps of the race a question is about, when it asks how the race went.

    Reads files, so call it off the event loop.
    """
    asked = _plain(question)
    if race is None or not _HOW.search(asked) or _NOT_THE_RACE.search(asked):
        return None
    which = _which(asked, race)
    return load_race_laps(*which) if which else None
