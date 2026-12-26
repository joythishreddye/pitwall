// A local stand-in for the PitWall API and OpenF1, for the e2e suite.
// It serves saved JSON only, so test runs never reach the production API, the chat or OpenF1
// (which answers 401 to everyone during a live F1 session). Unknown paths answer 404 and are logged,
// so a page that starts calling something new fails loudly instead of quietly going to production.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

// pathname -> fixture file (relative to FIXTURES). Query strings are ignored.
const ROUTES = new Map([
  // The season picker on /races: the 2026 count matches seasons-2026-races.json.
  ["/api/v1/seasons", "api/seasons.json"],
  ["/api/v1/standings/2026", "api/standings-2026.json"],
  // Every driver's and team's season (the API's own code run on public data, Dec 26 2026). This one stops at round 21,
  // as seasons-2026-races.json does; standings-2026-table-final.json is the season once it's over.
  ["/api/v1/standings/2026/table", "api/standings-2026-table.json"],
  ["/api/v1/seasons/2026/races", "api/seasons-2026-races.json"],
  // The off-season example (written by backend/scripts/write_briefing_fixtures.py); the reader's ?tz= is ignored.
  ["/api/v1/briefing", "api/briefing.json"],
  // One driver's page (saved 2026-11-28, after round 21). The results ignore the query too, so every season
  // picked on his page answers with his 2026 results.
  ["/api/v1/drivers/antonelli", "api/drivers-antonelli.json"],
  ["/api/v1/drivers/antonelli/results", "api/drivers-antonelli-results-2026.json"],
  // An empty driver list: the leader tile shows its no-photo state, as it does when OpenF1 refuses.
  ["/openf1/v1/drivers", "openf1/drivers.json"],
]);
// Every season before this one, whole (saved 2026-12-25 from production): the races and standings pages draw any of them.
for (let year = 2018; year <= 2025; year++) {
  ROUTES.set(`/api/v1/seasons/${year}/races`, `api/seasons-${year}-races.json`);
  ROUTES.set(`/api/v1/standings/${year}/table`, `api/standings-${year}-table.json`);
}
const RACE_IDS = new Set(["186", "190", "192", "193", "194", "195", "1388"]);
// Pit-stop strategy for a race page: the races not yet run (Qatar 195, Abu Dhabi 1388) have none, and the API
// answered none for Brazil 193 too (checked 2026-11-27: 2026's stops aren't in the database yet), and for Las Vegas
// 194 (checked 2026-11-28).
const NO_STRATEGY = new Set(["193", "194", "195", "1388"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function send(res, status, body) {
  res.writeHead(status, { ...CORS, "Content-Type": "application/json" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

export function startFixtureApi({ port, host = "127.0.0.1" }) {
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url ?? "/", `http://${host}`);
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS);
      res.end();
      return;
    }
    // Race details: the last three races and the two after them (ids 192–195 and 1388), so the homepage
    // finds its recent results whatever today's date is during the rest of the 2026 season.
    // And two for the race page (saved 2026-12-25): Monza (186), won from 19th, and Singapore (190), led from pole on
    // every lap. races-1388-run.json is Abu Dhabi once it was run; a test that wants it serves it itself.
    const race = /^\/api\/v1\/races\/(\d+)$/.exec(pathname);
    const strategy = /^\/api\/v1\/races\/(\d+)\/strategy$/.exec(pathname);
    const file =
      req.method !== "GET"
        ? undefined
        : race && RACE_IDS.has(race[1])
          ? `api/races-${race[1]}.json`
          : strategy && NO_STRATEGY.has(strategy[1])
            ? "api/races-strategy-none.json"
            : ROUTES.get(pathname);
    if (!file) {
      console.error(`fixture-api: no fixture for ${req.method} ${pathname}`);
      send(res, 404, { detail: `fixture-api: no fixture for ${req.method} ${pathname}` });
      return;
    }
    try {
      send(res, 200, await readFile(path.join(FIXTURES, file), "utf8"));
    } catch (err) {
      console.error(`fixture-api: can't read ${file}: ${err}`);
      send(res, 500, { detail: "fixture-api: fixture unreadable" });
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}
