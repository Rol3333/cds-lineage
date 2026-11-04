import { existsSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ReloadMetadataResult } from "@cds-visualiser/shared";
import { createApp } from "../src/app.js";
import { validateObjectName } from "../src/adt/validate.js";
import { FileSystemRepository } from "../src/repository/repository.js";
import { reloadMetadata } from "../src/repository/reload-metadata.js";

const roots: string[] = [];

async function makeRepo(systemKey = "DS4-100") {
  const root = await mkdtemp(join(tmpdir(), "cds-visualiser-reload-"));
  roots.push(root);
  const repo = new FileSystemRepository({
    root,
    system: { key: systemKey, sid: "DS4", client: "100" },
    logger: { warn: () => {} },
    now: () => new Date("2026-11-04T10:00:00.000Z"),
  });
  await repo.initialize();
  return { root, repo };
}

function start(app: ReturnType<typeof createApp>): Promise<import("node:http").Server> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function stop(server: import("node:http").Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});

describe("reloadMetadata", () => {
  it("adopts a manually added object directory, parses it and indexes it", async () => {
    const { root, repo } = await makeRepo();
    await repo.saveObject({
      name: "ZTEST",
      canonicalName: "ZTEST",
      objectType: "DDLS",
      objectSubtype: "DF",
      packageName: "SZD",
      metadataOnly: false,
      source: "define view entity ZTEST as select from CDPOS { key mandt }",
      sourceArtifact: "source.asddls",
      sourceFormat: "asddls",
      retrievalSource: "adt-ddl-read",
      cacheMode: "cache-first",
      candidates: [],
    });

    // Simulate a manually created definition: source file only, no metadata.
    const manualDir = join(
      root,
      "sap",
      "DS4-100",
      "packages",
      "_unassigned",
      "objects",
      "ZMANUAL",
    );
    await mkdir(manualDir, { recursive: true });
    await writeFile(
      join(manualDir, "source.asddls"),
      "define view entity ZMANUAL as select from I_Client { key mandt }",
      "utf8",
    );

    const result = await reloadMetadata(["ZTEST", "ZMANUAL", "ZMISSING"], {
      repository: repo,
      validate: validateObjectName,
    });

    expect(result.adopted).toBe(1);
    expect(result.missing).toBe(1);
    const manual = result.results.find((entry) => entry.name === "ZMANUAL");
    expect(manual?.status).toBe("adopted");
    const test = result.results.find((entry) => entry.name === "ZTEST");
    expect(test?.status).toBe("unchanged");
    const missing = result.results.find((entry) => entry.name === "ZMISSING");
    expect(missing?.status).toBe("not-in-cache");

    // The adopted object is now a first-class cached object with parsed artifacts.
    const cached = await repo.getObject("ZMANUAL");
    expect(cached).not.toBeNull();
    expect(cached?.source).toContain("ZMANUAL");
    expect(cached?.parsed?.sources.some((source) => source.name === "I_Client")).toBe(true);
    expect(cached?.metadata.retrieval.source).toBe("manual-import");
    expect((await repo.findObjects({ name: "ZMANUAL" })).length).toBe(1);
    expect(result.indexObjectCount).toBe(2);
  });

  it("re-parses stored CDS sources whose derived artifacts are missing", async () => {
    const { repo } = await makeRepo();
    await repo.saveObject({
      name: "ZSTALE",
      canonicalName: "ZSTALE",
      objectType: "DDLS",
      objectSubtype: "DF",
      packageName: "SZD",
      metadataOnly: false,
      source: "define view entity ZSTALE as select from CDPOS { key mandt }",
      sourceArtifact: "source.asddls",
      sourceFormat: "asddls",
      retrievalSource: "adt-ddl-read",
      cacheMode: "cache-first",
      candidates: [],
    });

    // Remove the parsed artifact so the cached copy becomes stale.
    const entry = (await repo.findObjects({ name: "ZSTALE" }))[0]!;
    const parsedFile = join(repo.systemDir, entry.objectDir, "parsed.json");
    await rm(parsedFile);
    expect((await repo.getObject("ZSTALE"))?.stale).toBe(true);

    const result = await reloadMetadata(["ZSTALE"], {
      repository: repo,
      validate: validateObjectName,
    });

    expect(result.reparsed).toBe(1);
    expect(result.results[0]?.status).toBe("reloaded");
    expect(existsSync(parsedFile)).toBe(true);
    expect((await repo.getObject("ZSTALE"))?.stale).toBe(false);
  });

  it("adopts a loose source file placed directly under objects/ using the name from the source", async () => {
    const { root, repo } = await makeRepo();
    // Layout as created by hand: no per-object directory, the object name
    // only appears inside the source (`define table dd07l`).
    const objectsDir = join(root, "sap", "DS4-100", "packages", "SDIC", "objects");
    await mkdir(objectsDir, { recursive: true });
    await writeFile(
      join(objectsDir, "source.table"),
      "@AbapCatalog.tableCategory : #TRANSPARENT\ndefine table dd07l {\n  key domname : domname not null;\n}",
      "utf8",
    );

    const result = await reloadMetadata(["DD07L"], {
      repository: repo,
      validate: validateObjectName,
    });

    expect(result.adopted).toBe(1);
    expect(result.results[0]?.status).toBe("adopted");
    const cached = await repo.getObject("DD07L");
    expect(cached?.metadata.object.type).toBe("TABL");
    expect(cached?.metadata.object.packageName).toBe("SDIC");
    expect(cached?.metadata.retrieval.source).toBe("manual-import");
    expect((await repo.findObjects({ name: "DD07L" })).length).toBe(1);

    // Idempotent: the loose file stays in place but is not re-adopted.
    const second = await reloadMetadata(["DD07L"], {
      repository: repo,
      validate: validateObjectName,
    });
    expect(second.adopted).toBe(0);
    expect(second.results[0]?.status).toBe("unchanged");
  });

  it("reports invalid names without processing them", async () => {
    const { repo } = await makeRepo();
    const result = await reloadMetadata(["not a name!"], {
      repository: repo,
      validate: validateObjectName,
    });
    expect(result.results[0]?.status).toBe("invalid-name");
  });
});

describe("POST /api/reload-metadata", () => {
  it("returns the reload summary", async () => {
    const app = createApp({
      provider: { resolve: async () => ({ resolution: "cache-miss", name: "A", canonicalName: "A" }) },
      reloadMetadata: async (names) => ({
        systemKey: "TEST",
        indexObjectCount: 3,
        adopted: 1,
        reparsed: 1,
        unchanged: 0,
        missing: 0,
        results: names.map((name) => ({ name, status: "adopted" as const })),
      }),
      validate: validateObjectName,
    });
    const server = await start(app);
    try {
      const address = server.address();
      if (address === null || typeof address === "string") throw new Error("No address");
      const res = await fetch(`http://127.0.0.1:${address.port}/api/reload-metadata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: ["ZMANUAL"] }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as ReloadMetadataResult;
      expect(body.adopted).toBe(1);
      expect(body.results[0]?.name).toBe("ZMANUAL");
    } finally {
      await stop(server);
    }
  });

  it("rejects a body without a names array", async () => {
    const app = createApp({
      provider: { resolve: async () => ({ resolution: "cache-miss", name: "A", canonicalName: "A" }) },
      reloadMetadata: async () => {
        throw new Error("should not be called");
      },
      validate: validateObjectName,
    });
    const server = await start(app);
    try {
      const address = server.address();
      if (address === null || typeof address === "string") throw new Error("No address");
      const res = await fetch(`http://127.0.0.1:${address.port}/api/reload-metadata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: "ZMANUAL" }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: { code?: string } };
      expect(body.error?.code).toBe("invalid-names");
    } finally {
      await stop(server);
    }
  });

  it("reports unavailability when the backend mode has no reloader", async () => {
    const app = createApp({
      provider: { resolve: async () => ({ resolution: "cache-miss", name: "A", canonicalName: "A" }) },
      validate: validateObjectName,
    });
    const server = await start(app);
    try {
      const address = server.address();
      if (address === null || typeof address === "string") throw new Error("No address");
      const res = await fetch(`http://127.0.0.1:${address.port}/api/reload-metadata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: [] }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: { code?: string } };
      expect(body.error?.code).toBe("unavailable");
    } finally {
      await stop(server);
    }
  });
});
