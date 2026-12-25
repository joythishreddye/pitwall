"""Write each race's lap facts for the chat, from its replay file.

Usage: python scripts/write_race_laps.py <replays_dir> <season>
Reads the round files of <replays_dir>/<season>/, or of <replays_dir> itself when it has
no such folder, and writes app/data/race_laps/<season>/<round>.json, compact. Every file
is made before the first is written, so a bad one writes nothing. Run it again after a
race's replay file is built, and commit what it wrote.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.replay.digest import DATA_DIR, digest


def main(replays: Path, season: int, out: Path = DATA_DIR) -> int:
    folder = replays / str(season)
    folder = folder if folder.is_dir() else replays
    texts = {}
    for path in sorted(p for p in folder.glob("*.json") if p.stem.isdigit()):
        race = digest(json.loads(path.read_text()))
        if race.season != season:
            print(f"NOTHING WRITTEN: {path} is a {race.season} race")
            return 1
        texts[race.round] = race.model_dump_json(exclude_defaults=True)
        print(
            f"{race.round:02d} {race.race}: {len(texts[race.round]) / 1024:.1f} KB, "
            f"{race.laps} laps, safety car {race.safety_car}, "
            f"virtual {race.virtual_safety_car}, red flag {race.red_flag}"
        )
    if not texts:
        print(f"NOTHING WRITTEN: no replay files in {folder}")
        return 1
    (out / str(season)).mkdir(parents=True, exist_ok=True)
    for rnd, text in texts.items():
        (out / str(season) / f"{rnd}.json").write_text(text + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), int(sys.argv[2])))
