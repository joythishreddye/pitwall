"""Who retired from a race, from a result's status, position text and laps.

One rule for the race docs the chat reads (app/ingestion/generate_knowledge.py)
and the homepage's OUT line (app/briefing/snapshot.py), so the two never
disagree about a race (#39).
"""

from collections.abc import Mapping

# Statuses that mean a car finished, on the lead lap or laps down
FINISHED_STATUSES = frozenset(
    {
        "Finished",
        "Lapped",
        "+1 Lap",
        "+2 Laps",
        "+3 Laps",
        "+4 Laps",
        "+5 Laps",
        "+6 Laps",
        "+7 Laps",
        "+8 Laps",
        "+9 Laps",
    }
)

# A driver who never took the start, or was thrown out after it, didn't
# retire: neither counts as a DNF (#39). "Withdrew" alone isn't proof of a
# non-start: Jolpica gives it to some mid-race retirements too.
DID_NOT_START = frozenset(
    {"Did not start", "Withdrew", "Did not qualify", "Did not prequalify"}
)
DISQUALIFIED = frozenset({"Disqualified", "Excluded"})


def did_not_start(row: Mapping) -> bool:
    """No lap done, and Jolpica marks a non-start: its W place or a non-start
    status. A driver with laps started, whatever his status says."""
    if row.get("laps"):
        return False
    return row.get("position_text") == "W" or row.get("status") in DID_NOT_START


def is_dnf(row: Mapping) -> bool:
    """Return True if the result is a retirement: not a finish, a non-start
    or a disqualification. A classified car that stopped in the last laps
    (position text "19", status "Retired") retired too."""
    status = row["status"]
    if status in FINISHED_STATUSES:
        return False
    if status in DISQUALIFIED or did_not_start(row):
        return False
    if status.startswith("+") and "Lap" in status:
        return False
    return True
