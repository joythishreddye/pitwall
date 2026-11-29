"""The day a race ran where it ran.

The races table stores Jolpica's race date and start time in UTC, so a Saturday
night race in Las Vegas (20:00 or 22:00 local) is stored on the Sunday. Pages and
the chat's race docs show the circuit's own day instead: the UTC start moved into
the circuit's time zone. Standard library only (the zones come from the tzdata
package in requirements.txt), like app.schedule.
"""

from __future__ import annotations

from datetime import UTC, datetime
from datetime import date as Date
from datetime import time as Time
from zoneinfo import ZoneInfo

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
    day: str | None, start: str | None, circuit_ref: str | None
) -> str | None:
    """The race's date at its circuit, as "YYYY-MM-DD".

    ``day`` and ``start`` are the stored date and UTC start ("04:00:00", with or
    without Jolpica's "Z"). Without a start, a known zone or a readable date and
    time, the stored date: it's the right day for every race that doesn't cross
    midnight UTC, which is all of them but Las Vegas.
    """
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
