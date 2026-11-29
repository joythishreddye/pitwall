"""A race's date at its circuit, from the stored UTC date and start."""

from pathlib import Path

import pytest

from app.race_days import CIRCUIT_ZONES, local_date


@pytest.mark.parametrize(
    ("day", "start", "expected"),
    [
        # As stored: Saturday night in Las Vegas is Sunday in UTC
        ("2023-11-19", "06:00:00", "2023-11-18"),  # 22:00 PST
        ("2025-11-23", "04:00:00", "2025-11-22"),  # 20:00 PST
        ("2026-11-22", "04:00:00Z", "2026-11-21"),  # with Jolpica's Z
    ],
)
def test_las_vegas_runs_on_saturday_night_local(day, start, expected) -> None:
    assert local_date(day, start, "vegas") == expected


@pytest.mark.parametrize(
    ("day", "start", "circuit"),
    [
        ("2026-03-08", "04:00:00", "albert_park"),  # 15:00 in Melbourne
        ("2026-03-29", "05:00:00", "suzuka"),  # 14:00 in Japan
        ("2026-10-11", "12:00:00", "marina_bay"),  # 20:00 in Singapore
        ("2026-11-01", "17:00:00", "interlagos"),  # 14:00 in São Paulo
        ("2026-10-25", "20:00:00", "rodriguez"),  # 14:00 in Mexico City
        ("2026-05-03", "17:00:00", "miami"),  # 13:00 in Miami
    ],
)
def test_other_races_keep_their_stored_day(day, start, circuit) -> None:
    assert local_date(day, start, circuit) == day


@pytest.mark.parametrize(
    ("day", "start", "circuit"),
    [
        ("2026-11-22", None, "vegas"),  # no start time
        ("2026-11-22", "04:00:00", None),  # no circuit
        ("2026-11-22", "04:00:00", "reims"),  # a circuit with no zone listed
        ("2026-11-22", "4pm", "vegas"),  # a time it can't read
        ("not a date", "04:00:00", "vegas"),
    ],
)
def test_without_what_it_needs_it_keeps_the_stored_date(day, start, circuit) -> None:
    assert local_date(day, start, circuit) == day


def test_no_date_stays_none() -> None:
    assert local_date(None, "04:00:00", "vegas") is None


def test_every_circuit_with_a_race_doc_has_a_zone() -> None:
    # The race docs are named <season>-r<round>-<circuit ref>.md, one per race
    races = Path(__file__).resolve().parents[1] / "knowledge" / "races"
    refs = {p.stem.split("-", 2)[2] for p in races.glob("*.md")}
    assert refs, "no race docs found"
    assert refs <= CIRCUIT_ZONES.keys(), sorted(refs - CIRCUIT_ZONES.keys())
