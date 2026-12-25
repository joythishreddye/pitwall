import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRace } from "./load";

const monza = JSON.parse(readFileSync("e2e/fixtures/api/races-186.json", "utf8"));
const pending = { ...monza, results: [] };

/** What each request asked for, and how long the site may keep the answer. */
const asked: { url: string; keep: number | false | undefined; cache: string | undefined }[] = [];
let answers: unknown[] = [];

beforeEach(() => {
  asked.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked.push({ url: url.replace(/^.*\/api/, "/api"), keep: init.next?.revalidate, cache: init.cache });
    return Response.json(answers.length > 1 ? answers.shift() : answers[0]);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("loadRace", () => {
  it("asks once for a race with a result, and keeps it a day", async () => {
    answers = [monza];
    vi.setSystemTime(`${monza.date}T20:00:00Z`);
    expect((await loadRace("186"))?.results.length).toBeGreaterThan(0);
    expect(asked).toEqual([{ url: "/api/v1/races/186", keep: 86_400, cache: undefined }]);
  });

  it("asks once for a race still to come", async () => {
    answers = [pending];
    vi.setSystemTime(new Date(Date.parse(monza.date) - 1000));
    expect((await loadRace("186"))?.results).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it("gives the result of a race that was kept without one", async () => {
    answers = [pending, monza];
    vi.setSystemTime(`${monza.date}T20:00:00Z`);
    expect((await loadRace("186"))?.results.length).toBeGreaterThan(0);
  });

  it("asks again at one address every five minutes, which the site keeps", async () => {
    answers = [pending];
    const visit = async (time: string) => {
      vi.setSystemTime(`${monza.date}T${time}Z`);
      await loadRace("186");
      return asked.at(-1)?.url;
    };
    const first = await visit("20:00:00");
    expect(first).toMatch(/^\/api\/v1\/races\/186\?at=\d+$/);
    expect(await visit("20:04:59")).toBe(first);
    expect(await visit("20:05:00")).not.toBe(first);
    // Never a request the site can't keep: every visit would reach the API
    expect(asked.every((a) => a.cache === undefined && Number(a.keep) > 0)).toBe(true);
    expect(asked.at(-1)?.keep).toBe(300);
  });

  it("asks nothing for an id no race can have", async () => {
    answers = [monza];
    for (const id of ["0", "-1", "1.5", "abc"]) expect(await loadRace(id), id).toBeNull();
    expect(asked).toEqual([]);
  });
});
