// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultProject } from "@/lib/music/catalog";

const validPayload = () => ({
  project: createDefaultProject(),
  goal: "continue" as const,
  mood: "balanced",
  complexity: 5,
  localSuggestions: [],
});

const requestFor = (body: string, headers: HeadersInit = {}) => new Request("http://localhost/api/suggestions", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body,
});

const loadRoute = async () => {
  vi.resetModules();
  return import("./route");
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("POST /api/suggestions", () => {
  it("rejects malformed JSON without caching an error response", async () => {
    const { POST } = await loadRoute();
    const response = await POST(requestFor("{not-json"));

    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects an oversized body before schema validation", async () => {
    const { POST } = await loadRoute();
    const response = await POST(requestFor(`{"payload":"${"x".repeat(256 * 1024)}"}`));

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: "The suggestion request is too large." });
  });

  it("returns a safe unavailable response when no API key is configured", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const { POST } = await loadRoute();
    const response = await POST(requestFor(JSON.stringify(validPayload())));

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("does not trust x-forwarded-for unless proxy trust is explicitly configured", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const { POST } = await loadRoute();
    let response: Response | undefined;
    for (let index = 0; index < 11; index += 1) {
      response = await POST(requestFor(JSON.stringify(validPayload()), {
        "X-Forwarded-For": `203.0.113.${index + 1}`,
      }));
    }

    expect(response?.status).toBe(429);
    expect(response?.headers.get("Retry-After")).toMatch(/^\d+$/);
  });

  it("uses a provider header when the provider marks the request as trusted", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("VERCEL", "1");
    const { POST } = await loadRoute();
    let response: Response | undefined;
    for (let index = 0; index < 11; index += 1) {
      response = await POST(requestFor(JSON.stringify(validPayload()), {
        "X-Vercel-Forwarded-For": "2001:db8::1",
      }));
    }

    expect(response?.status).toBe(429);
  });
});
