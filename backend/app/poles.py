"""Who has a race's pole position.

It's the first place on the grid, not the fastest qualifying lap: a driver who starts
further back for a penalty doesn't have it (Verstappen at Spa in 2022, 2023 and 2024),
and in 2021 a sprint's winner did. That matches the official count for every driver
since 2018 but at one race: in 2022 a sprint weekend's pole went to the fastest in
qualifying, and at São Paulo the sprint then put another car first on the grid.
"""

from __future__ import annotations

# (season, round): the ref of the driver who has the pole without starting first
_POLE_WITHOUT_STARTING_FIRST = {(2022, 21): "kevin_magnussen"}


def has_pole(
    driver_ref: str, grid: int | None, season: int | None, rnd: int | None
) -> bool:
    """Whether a driver has the pole of the race he started from ``grid``."""
    if season is not None and rnd is not None:
        holder = _POLE_WITHOUT_STARTING_FIRST.get((season, rnd))
        if holder is not None:
            return driver_ref == holder
    return grid == 1
