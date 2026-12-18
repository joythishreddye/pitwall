// `npm run look` runs this first. It refuses when another Playwright browser is up or the look's ports are taken,
// so one server and one headless browser run at a time (the laptop froze once under parallel dev servers plus
// browser automation). These are the UI gate's own checks (gates.py: is_browser_cmd, browser_procs, port_busy).
import { execFileSync } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { FIXTURE_API_PORT } from "../e2e/fixture-build.mjs";

// A browser is judged by its executable, never by a mention of the cache path elsewhere on the command line
const BROWSER_EXE = /^\S*\/ms-playwright[^/\s]*\/\S+/; // a browser from Playwright's cache
const BROWSER_PROFILE = /\s--user-data-dir=\S*\/ms-playwright/; // a system Chrome on a Playwright profile
const CLI_DAEMON = /^\S*\/node\S*\s+\S*\/cliDaemon\.js(\s|$)/; // a playwright-cli session daemon
const NOT_BROWSER =
  /^\S*\/(?:[a-z]*sh|python[\d.]*|grep|egrep|ps|pgrep|env|perl|ruby|cat|sed|awk)(\s|$)|^(?:[a-z]*sh|python[\d.]*|grep|ps|env)(\s|$)/;

/** The look's server (e2e/serve.mjs, the UI gate's port in verify.json) and its fixture API. */
export const LOOK_PORTS = [3100, FIXTURE_API_PORT];

/**
 * Whether a process's command line is a Playwright browser.
 * @param {string} cmd
 */
export function isBrowser(cmd) {
  if (NOT_BROWSER.test(cmd)) return false;
  return BROWSER_EXE.test(cmd) || BROWSER_PROFILE.test(cmd) || CLI_DAEMON.test(cmd);
}

/**
 * The Playwright browsers in `ps -axo pid=,command=` output, leaving out one pid (this process).
 * @param {string} psOutput
 * @param {number} [self]
 * @returns {{ pid: number, cmd: string }[]}
 */
export function browsersIn(psOutput, self = process.pid) {
  const found = [];
  for (const line of psOutput.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(.+)$/);
    if (m && Number(m[1]) !== self && isBrowser(m[2])) found.push({ pid: Number(m[1]), cmd: m[2] });
  }
  return found;
}

/**
 * Whether something already listens on the port, on either loopback address: a server bound to ::1 alone never
 * answers on 127.0.0.1 (gates.py's port_busy checks 127.0.0.1 only).
 * @param {number} port
 * @param {string[]} [hosts]
 * @returns {Promise<boolean>}
 */
export async function portBusy(port, hosts = ["127.0.0.1", "::1"]) {
  const answers = await Promise.all(hosts.map((host) => answersOn(port, host)));
  return answers.some(Boolean);
}

/**
 * Whether a connection to the port on this address succeeds within a second.
 * @param {number} port
 * @param {string} host
 * @returns {Promise<boolean>}
 */
function answersOn(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    /** @param {boolean} busy */
    const done = (busy) => {
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(1000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * What stops a look from starting: other Playwright browsers, then taken ports. Empty when it may start.
 * @param {number[]} ports
 * @param {string} psOutput
 * @returns {Promise<string[]>}
 */
export async function blockers(ports, psOutput) {
  const found = browsersIn(psOutput).map(
    (b) => `another Playwright browser is running: pid ${b.pid} ${b.cmd.slice(0, 90)}`,
  );
  for (const port of ports) if (await portBusy(port)) found.push(`port ${port} is already in use`);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = await blockers(LOOK_PORTS, execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
  if (found.length > 0) {
    console.error(
      `look: not started (one server and one browser at a time):\n- ${found.join("\n- ")}\n` +
        "A server is a look's own leftover only if it started while that look ran and from no terminal " +
        "(ps -o lstart=,tty= -p <pid>); any other is his, so leave it. The UI gate stops its own server and browser " +
        "when it ends, so wait for it.",
    );
    process.exit(1);
  }
}
