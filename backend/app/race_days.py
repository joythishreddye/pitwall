"""The day a race ran where it ran.

The races table stores Jolpica's race date and start time in UTC, so a Saturday
night race in Las Vegas (20:00 or 22:00 local) is stored on the Sunday. The API
gives the circuit's own day beside the stored date (``local_date``), and the race
docs' Date line uses it: the UTC start moved into the circuit's time zone.
Standard library only (the zones come from the tzdata package in
requirements.txt), like app.schedule.
"""

from __future__ import annotations

from datetime import UTC, datetime
from datetime import date as Date
from datetime import time as Time
from zoneinfo import ZoneInfo

from app.race_starts import race_date, race_time

# Every circuit with a race in the races table (2018 on), by Jolpica's circuit
# ref. A circuit missing here keeps the stored date.
CIRCUIT_ZONES: dict[str, str] = {
    "albert_park": "Australia/Melbourne",
    "americas": "America/Chicago",
    "bahrain": "Asia/Bahrain",
    "baku": "Asia/Baku",
    "catalunya": "Europe/Madrid",
    "hockenheimring": "Europe/Berlin",
    "hungaroring": "Europe/Budapest",
    "imola": "Europe/Rome",
    "interlagos": "America/Sao_Paulo",
    "istanbul": "Europe/Istanbul",
    "jeddah": "Asia/Riyadh",
    "losail": "Asia/Qatar",
    "madring": "Europe/Madrid",
    "marina_bay": "Asia/Singapore",
    "miami": "America/New_York",
    "monaco": "Europe/Monaco",
    "monza": "Europe/Rome",
    "mugello": "Europe/Rome",
    "nurburgring": "Europe/Berlin",
    "portimao": "Europe/Lisbon",
    "red_bull_ring": "Europe/Vienna",
    "ricard": "Europe/Paris",
    "rodriguez": "America/Mexico_City",
    "sepang": "Asia/Kuala_Lumpur",
    "shanghai": "Asia/Shanghai",
    "silverstone": "Europe/London",
    "sochi": "Europe/Moscow",
    "spa": "Europe/Brussels",
    "suzuka": "Asia/Tokyo",
    "vegas": "America/Los_Angeles",
    "villeneuve": "America/Toronto",  # Montreal keeps Toronto's clock
    "yas_marina": "Asia/Dubai",
    "zandvoort": "Europe/Amsterdam",
}


def local_date(
    season: int | str,
    rnd: int | str,
    day: str | None,
    start: str | None,
    circuit_ref: str | None,
) -> str | None:
    """The race's date at its circuit, as "YYYY-MM-DD".

    ``day`` and ``start`` are the stored date and UTC start ("04:00:00", with or
    without Jolpica's "Z"). A start Jolpica stores wrong is fixed first
    (app/race_starts.py), so a row stored before its override still reads right.
    Without a start, a known zone or a readable date and time, the stored date:
    it's the right day for every race that doesn't cross midnight UTC, which is
    all of them but Las Vegas. A malformed overrides file, which fails the seed
    loudly, leaves the stored values here, so it can't fail a page.
    """
    try:
        day, start = race_date(season, rnd, day), race_time(season, rnd, start)
    except ValueError:
        pass
    zone = CIRCUIT_ZONES.get(circuit_ref or "")
    if not day or not start or not zone:
        return day
    try:
        utc = datetime.combine(
            Date.fromisoformat(day), Time.fromisoformat(start.rstrip("Z")), UTC
        )
    except ValueError:
        return day
    return utc.astimezone(ZoneInfo(zone)).date().isoformat()
