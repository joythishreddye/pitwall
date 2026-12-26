/**
 * Which races have a lap file. Each season's index is written beside its files (build_replays.py) and read at build
 * time, so the page never asks for a file that isn't there.
 */
import season2018 from "@/public/replays/2018/index.json";
import season2019 from "@/public/replays/2019/index.json";
import season2020 from "@/public/replays/2020/index.json";
import season2021 from "@/public/replays/2021/index.json";
import season2022 from "@/public/replays/2022/index.json";
import season2023 from "@/public/replays/2023/index.json";
import season2024 from "@/public/replays/2024/index.json";
import season2025 from "@/public/replays/2025/index.json";
import season2026 from "@/public/replays/2026/index.json";

const ROUNDS = new Map([season2018, season2019, season2020, season2021, season2022, season2023, season2024, season2025, season2026].map((s) => [s.season, new Set(s.rounds)]));

/** Every season with lap files, the oldest first. */
export const SEASONS_WITH_LAPS = [...ROUNDS.keys()];

/** The rounds of a season with a lap file, in order. */
export function roundsOf(season: number): number[] {
  return [...(ROUNDS.get(season) ?? [])];
}

/** The race's lap file on the site itself, or null when it has none. */
export function replayPath(season: number, round: number): string | null {
  return ROUNDS.get(season)?.has(round) ? `/replays/${season}/${String(round).padStart(2, "0")}.json` : null;
}
