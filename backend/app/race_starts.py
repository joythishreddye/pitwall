"""Race start times Jolpica stores wrong, fixed by a small file the code ships with.

``app/data/overrides/race_starts.json`` maps a season and a round to the race's
real start, in Jolpica's own time format ("17:00:00Z"), or with its UTC date too
("2024-11-24T06:00:00Z") when Jolpica's date is wrong as well; keys starting with
"_" are notes. The seed (app/ingestion/jolpica_ingest.py) and the session times file
(app/schedule.py, written by scripts/fetch_schedule.py) both apply it, so every
refresh keeps the fixed time. Standard library only, like app.schedule.
"""

from __future__ import annotations

import json
import re
from datetime import date
from functools import cache
from pathlib import Path

PATH = Path(__file__).resolve().parent / "data" / "overrides" / "race_starts.json"
_START = re.compile(
    r"(?:(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))T)?"
    r"((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\dZ)"
)


def load_overrides(path: Path = PATH) -> dict[tuple[int, int], tuple[str | None, str]]:
    """{(season, round): (date or None, "HH:MM:SSZ")}. A malformed entry raises
    ValueError, so a typo fails the tests instead of shifting a race.
    """
    data = json.loads(path.read_text())
    out = {}
    for season, rounds in data.items():
        if season.startswith("_"):
            continue
        for rnd, start in rounds.items():
            match = _START.fullmatch(start) if isinstance(start, str) else None
            if match is None:
                raise ValueError(
                    f"{season} round {rnd}: {start!r} isn't HH:MM:SSZ"
                    " or YYYY-MM-DDTHH:MM:SSZ"
                )
            try:
                if match[1]:
                    date.fromisoformat(match[1])  # no February 30th
            except ValueError as err:
                raise ValueError(
                    f"{season} round {rnd}: {start!r} isn't a real date"
                ) from err
            out[(int(season), int(rnd))] = (match[1], match[2])
    return out


@cache
def _overrides() -> dict[tuple[int, int], tuple[str | None, str]]:
    return load_overrides()


def race_time(
    season: int | str, rnd: int | str, jolpica_time: str | None
) -> str | None:
    """The race's start time: the override when there is one, else Jolpica's."""
    fixed = _overrides().get((int(season), int(rnd)))
    return fixed[1] if fixed else jolpica_time


def race_date(
    season: int | str, rnd: int | str, jolpica_date: str | None
) -> str | None:
    """The race's UTC date: the override's when it gives one, else Jolpica's."""
    fixed = _overrides().get((int(season), int(rnd)))
    return fixed[0] if fixed and fixed[0] else jolpica_date
