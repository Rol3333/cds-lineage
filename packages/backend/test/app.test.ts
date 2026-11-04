import { afterEach, describe, expect, it } from "vitest";
import type { AnalyzeResult, CacheMode, ObjectSource } from "@cds-visualiser/shared";
import { createApp } from "../src/app.js";
import type { ObjectProvider } from "../src/adt/types.js";
import { validateObjectName } from "../src/adt/validate.js";

const modes: CacheMode[] = ["cache-only", "cache-first", "refresh"];

class FakeProvider implements ObjectProvider {
  constructor(private readonly mode: CacheMode) {}

  async resolve(name: string) {
    return {
      resolution: "resolved" as const,
      name,
      canonicalName: name.toUpperCase(),
      objectType: "DDLS",
      objectSubtype: "DF",
      source: `define view entity ${name.toUpperCase()} as select from T { key T.f }`,
      sourceFormat: "asddls" as const,
    };
  }
}

function createProviderFor(handler: (mode: CacheMode) => FakeProvider) {
  return handler;
}

function makeResult(rootId: string): AnalyzeResult {
  return {
    graph: {
      rootId,
      maxDepth: 1,
      nodes: [
        {
          id: rootId,
          name: rootId,
          kind: "cds",
          depth: 0,
          status: "loaded",
          expandable: true,
          dependencies: [],
        },
      ],
      edges: [],
      warnings: [],
    },
    truncated: false,
  };
}

function start(app: ReturnType<typeof createApp>): Promise<import("node:http").Server> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function stop(server: import("node:http").Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function analyze(server: import("node:http").Server, body: object): Promise<Response> {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No listening address");
  return fetch(`http://127.0.0.1:${address.port}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("per-request cache modes", () => {
  afterEach(() => {
    // Restore process-level test isolation: none needed here, but keep hooks clear.
  });

  it.each(modes)("uses %s on every root action", async (mode) => {
    let requestedMode: CacheMode | undefined;
    const app = createApp({
      provider: new FakeProvider("cache-first"),
      providerForMode: createProviderFor((providerMode) => {
        requestedMode = providerMode;
        return new FakeProvider(providerMode);
      }),
      cacheMode: "cache-first",
      systemKey: "TEST",
      concurrency: 2,
      validate: validateObjectName,
    });
    const server = await start(app);
    try {
      const res = await analyze(server, { name: "A", maxDepth: 1, cacheMode: mode });
      expect(res.status).toBe(200);
      const result = (await res.json()) as AnalyzeResult;
      expect(requestedMode).toBe(mode);
      expect(result.cache?.mode).toBe(mode);
      expect(result.cache?.systemKey).toBe("TEST");
    } finally {
      await stop(server);
    }
  });

  it("falls back to the configured mode when cacheMode is absent", async () => {
    let requestedMode: CacheMode | undefined;
    const app = createApp({
      provider: new FakeProvider("cache-first"),
      providerForMode: createProviderFor((providerMode) => {
        requestedMode = providerMode;
        return new FakeProvider(providerMode);
      }),
      cacheMode: "cache-first",
      systemKey: "TEST",
      concurrency: 2,
      validate: validateObjectName,
    });
    const server = await start(app);
    try {
      const res = await analyze(server, { name: "A", maxDepth: 1 });
      expect(res.status).toBe(200);
      const result = (await res.json()) as AnalyzeResult;
      expect(requestedMode).toBe("cache-first");
      expect(result.cache?.mode).toBe("cache-first");
    } finally {
      await stop(server);
    }
  });
});

describe("GET /api/source", () => {
  const fakeSource: ObjectSource = {
    name: "ZC_TEST",
    canonicalName: "ZC_TEST",
    objectType: "DDLS",
    objectSubtype: "DF",
    packageName: "ZPKG",
    sourceFormat: "asddls",
    sourceBytes: 42,
    source: "define view entity ZC_TEST as select from I_Foo { key F }",
    retrievedAt: "2026-11-04T10:00:00.000Z",
  };

  async function get(server: import("node:http").Server, query: string): Promise<Response> {
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("No listening address");
    return fetch(`http://127.0.0.1:${address.port}/api/source${query}`);
  }

  it("returns the stored source for a cached object", async () => {
    const requested: string[] = [];
    const app = createApp({
      provider: new FakeProvider("cache-first"),
      cacheMode: "cache-first",
      validate: validateObjectName,
      sourceReader: async (name) => {
        requested.push(name);
        return fakeSource;
      },
    });
    const server = await start(app);
    try {
      const res = await get(server, "?name=zc_test");
      expect(res.status).toBe(200);
      const body = (await res.json()) as ObjectSource;
      expect(requested).toEqual(["zc_test"]);
      expect(body.canonicalName).toBe("ZC_TEST");
      expect(body.source).toContain("define view entity");
      expect(body.sourceFormat).toBe("asddls");
    } finally {
      await stop(server);
    }
  });

  it("reports not-in-cache when the repository has no source", async () => {
    const app = createApp({
      provider: new FakeProvider("cache-first"),
      cacheMode: "cache-first",
      validate: validateObjectName,
      sourceReader: async () => null,
    });
    const server = await start(app);
    try {
      const res = await get(server, "?name=Z_MISSING");
      expect(res.status).toBe(404);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("not-in-cache");
    } finally {
      await stop(server);
    }
  });

  it("rejects an invalid object name with 400", async () => {
    const app = createApp({
      provider: new FakeProvider("cache-first"),
      cacheMode: "cache-first",
      validate: validateObjectName,
      sourceReader: async () => null,
    });
    const server = await start(app);
    try {
      const res = await get(server, "?name=BAD%20NAME!");
      expect(res.status).toBe(400);
    } finally {
      await stop(server);
    }
  });

  it("requires the name query parameter", async () => {
    const app = createApp({
      provider: new FakeProvider("cache-first"),
      cacheMode: "cache-first",
      validate: validateObjectName,
    });
    const server = await start(app);
    try {
      const res = await get(server, "");
      expect(res.status).toBe(400);
    } finally {
      await stop(server);
    }
  });
});
