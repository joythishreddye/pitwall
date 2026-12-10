import { afterEach, describe, expect, it, vi } from "vitest";
import { api, apiOrigin } from "./api-client";

/** Stub fetch with a 200 JSON answer and return the mock, to read what each call sent. */
function stubFetch() {
  const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The headers one fetch call sent. */
function sentHeaders(fetchMock: ReturnType<typeof stubFetch>, call = 0): Headers {
  const init = (fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1];
  return new Headers(init.headers);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api.get", () => {
  // A GET with no Content-Type is a simple request: the browser sends it to the API's origin without a preflight
  it("sends no Content-Type", async () => {
    const fetchMock = stubFetch();
    await api.get("/api/v1/briefing");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentHeaders(fetchMock).has("content-type")).toBe(false);
  });

  it("still sends a caller's own headers", async () => {
    const fetchMock = stubFetch();
    await api.get("/api/v1/briefing", { headers: { "X-Example": "1" } });
    const headers = sentHeaders(fetchMock);
    expect(headers.get("x-example")).toBe("1");
    expect(headers.has("content-type")).toBe(false);
  });
});

describe("api.post", () => {
  it("keeps Content-Type: application/json, since it sends a JSON body", async () => {
    const fetchMock = stubFetch();
    await api.post("/api/v1/notify", { email: "a@b.c" });
    expect(sentHeaders(fetchMock).get("content-type")).toBe("application/json");
  });
});

describe("apiOrigin", () => {
  it("is the base URL's origin, without a path", () => {
    expect(apiOrigin("https://api.example.com/some/path")).toBe("https://api.example.com");
    expect(apiOrigin("http://127.0.0.1:8100")).toBe("http://127.0.0.1:8100");
  });

  it("is null for a base that isn't a full URL", () => {
    expect(apiOrigin("")).toBeNull();
    expect(apiOrigin("/api")).toBeNull();
  });
});
