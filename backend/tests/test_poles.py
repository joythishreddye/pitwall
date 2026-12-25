"""Pole positions: the count the driver pages and the chat give is the official one."""

from collections import Counter

from app.poles import has_pole

# Who started first in each round, from the race results (Jolpica)
FIRST_ON_THE_GRID = {
    2018: "hamilton vettel vettel vettel hamilton ricciardo vettel hamilton bottas "
    "hamilton vettel hamilton hamilton raikkonen hamilton bottas hamilton "
    "hamilton ricciardo hamilton hamilton",
    2019: "hamilton leclerc bottas bottas bottas hamilton vettel hamilton leclerc "
    "bottas hamilton max_verstappen leclerc leclerc leclerc leclerc vettel "
    "leclerc bottas max_verstappen hamilton",
    2020: "bottas hamilton hamilton hamilton bottas hamilton hamilton hamilton "
    "hamilton hamilton bottas hamilton bottas stroll hamilton bottas max_verstappen",
    2021: "max_verstappen hamilton bottas hamilton leclerc leclerc max_verstappen "
    "max_verstappen max_verstappen max_verstappen hamilton max_verstappen "
    "max_verstappen max_verstappen norris bottas max_verstappen bottas bottas "
    "hamilton hamilton max_verstappen",
    2022: "leclerc perez leclerc max_verstappen leclerc leclerc leclerc leclerc "
    "max_verstappen sainz max_verstappen leclerc russell sainz max_verstappen "
    "leclerc leclerc max_verstappen sainz max_verstappen russell max_verstappen",
    2023: "max_verstappen perez max_verstappen leclerc perez max_verstappen "
    "max_verstappen max_verstappen max_verstappen max_verstappen hamilton leclerc "
    "max_verstappen sainz sainz max_verstappen max_verstappen leclerc leclerc "
    "max_verstappen leclerc max_verstappen",
    2024: "max_verstappen max_verstappen max_verstappen max_verstappen max_verstappen "
    "max_verstappen max_verstappen leclerc russell norris max_verstappen russell "
    "norris leclerc norris norris leclerc norris norris sainz norris russell "
    "russell norris",
    2025: "norris piastri max_verstappen piastri max_verstappen max_verstappen piastri "
    "norris piastri russell norris max_verstappen norris leclerc piastri "
    "max_verstappen max_verstappen russell max_verstappen norris norris norris "
    "piastri max_verstappen",
    2026: "russell antonelli antonelli antonelli russell antonelli russell russell "
    "antonelli antonelli norris norris gasly norris russell max_verstappen "
    "max_verstappen antonelli hamilton norris max_verstappen russell hadjar",
}

# The official counts since 2018: each driver's total after 2026's last race, less
# the poles he had before 2018
# (en.wikipedia.org/wiki/List_of_Formula_One_polesitters, read Dec 25, 2026)
OFFICIAL = {
    "max_verstappen": 51,
    "hamilton": 105 - 72,
    "leclerc": 27,
    "norris": 20,
    "bottas": 20 - 4,
    "russell": 13,
    "vettel": 57 - 50,
    "antonelli": 7,
    "sainz": 6,
    "piastri": 6,
    "perez": 3,
    "ricciardo": 3 - 1,
    "raikkonen": 18 - 17,
    "stroll": 1,
    "kevin_magnussen": 1,
    "gasly": 1,
    "hadjar": 1,
}


def test_every_drivers_poles_since_2018_are_the_official_count() -> None:
    poles: Counter[str] = Counter()
    for season, line in FIRST_ON_THE_GRID.items():
        for rnd, first in enumerate(line.split(), start=1):
            for driver in OFFICIAL:
                grid = 1 if driver == first else 2
                poles[driver] += has_pole(driver, grid, season, rnd)
    assert poles == Counter(OFFICIAL)
    assert sum(poles.values()) == 196


def test_the_fastest_in_qualifying_doesnt_have_the_pole_after_a_penalty() -> None:
    # Spa 2024: Verstappen was fastest and started 11th, so the pole is Leclerc's
    assert not has_pole("max_verstappen", 11, 2024, 14)
    assert has_pole("leclerc", 1, 2024, 14)


def test_sao_paulo_2022s_pole_is_magnussens_though_russell_started_first() -> None:
    assert has_pole("kevin_magnussen", 8, 2022, 21)
    assert not has_pole("russell", 1, 2022, 21)


def test_a_race_whose_season_isnt_known_goes_by_the_grid() -> None:
    assert has_pole("russell", 1, None, None)
    assert not has_pole("russell", 0, None, None)  # the pit lane
    assert not has_pole("russell", None, None, None)
