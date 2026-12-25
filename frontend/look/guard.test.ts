import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { blockers, browsersIn, isBrowser, portBusy } from "./guard.mjs";

const HEADLESS = "/Users/x/Library/Caches/ms-playwright/chromium_headless_shell-1200/chrome-mac/headless_shell";

describe("isBrowser", () => {
  it("finds a browser from Playwright's cache", () => {
    expect(isBrowser(`${HEADLESS} --headless --remote-debugging-pipe`)).toBe(true);
  });

  it("finds a system Chrome on a Playwright profile", () => {
    expect(
      isBrowser("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/tmp/ms-playwright-x1"),
    ).toBe(true);
  });

  it("finds a playwright-cli session daemon", () => {
    expect(isBrowser("/opt/homebrew/bin/node /Users/x/.npm/_npx/1/node_modules/playwright/lib/cliDaemon.js")).toBe(
      true,
    );
  });

  it("ignores a shell or a grep that only names the cache", () => {
    expect(isBrowser("/bin/zsh -c ls /Users/x/Library/Caches/ms-playwright/chromium-1200")).toBe(false);
    expect(isBrowser("grep ms-playwright")).toBe(false);
  });

  it("ignores a person's own Chrome", () => {
    expect(isBrowser("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --type=renderer")).toBe(false);
  });
});

describe("browsersIn", () => {
  const ps = `  123 ${HEADLESS} --headless\n  456 /bin/zsh -c echo hi\n\n  789 /usr/sbin/cfprefsd agent\n`;

  it("lists the Playwright browsers in ps output", () => {
    expect(browsersIn(ps, 999)).toEqual([{ pid: 123, cmd: `${HEADLESS} --headless` }]);
  });

  it("leaves out its own pid", () => {
    expect(browsersIn(ps, 123)).toEqual([]);
  });
});

describe("portBusy and blockers", () => {
  let server: net.Server | undefined;

  afterEach(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
  });

  async function listen(host = "127.0.0.1"): Promise<number> {
    const s = net.createServer();
    server = s;
    await new Promise<void>((resolve) => s.listen({ port: 0, host, ipv6Only: host.includes(":") }, resolve));
    return (s.address() as net.AddressInfo).port;
  }

  it("sees a port something listens on, and a free one", async () => {
    const port = await listen();
    expect(await portBusy(port)).toBe(true);
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
    expect(await portBusy(port)).toBe(false);
  });

  it("sees a server that listens on the IPv6 loopback only", async () => {
    const port = await listen("::1");
    expect(await portBusy(port)).toBe(true);
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
    expect(await portBusy(port)).toBe(false);
  });

  it("names every reason not to start, and none when all is clear", async () => {
    const port = await listen();
    expect(await blockers([port], `  123 ${HEADLESS} --headless\n`)).toEqual([
      `another Playwright browser is running: pid 123 ${`${HEADLESS} --headless`.slice(0, 90)}`,
      `port ${port} is already in use`,
    ]);
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
    expect(await blockers([port], "  456 /bin/zsh -c echo hi\n")).toEqual([]);
  });
});

describe("NOT_BROWSER", () => {
  it("does not count a shell or grep whose command text names a Playwright profile", () => {
    expect(isBrowser("/bin/zsh -c open-it --user-data-dir=/Users/x/Library/Caches/ms-playwright/mcp-chrome")).toBe(false);
    expect(isBrowser("grep -- --user-data-dir=/Users/x/Library/Caches/ms-playwright/p")).toBe(false);
  });
});
