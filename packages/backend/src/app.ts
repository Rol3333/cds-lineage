import { randomUUID } from "node:crypto";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import type {
  AnalyzeRequest,
  CacheMode,
  ObjectSource,
  ReloadMetadataResult,
} from "@cds-visualiser/shared";
import {
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_OBJECTS,
  isCacheMode,
  MAX_DEPTH_LIMIT,
} from "@cds-visualiser/shared";
import type { ObjectProvider } from "./adt/types.js";
import { analyze, type NameValidator } from "./collector/collector.js";
import { sanitizeCorrelationId, runWithLogContext } from "./logging/context.js";
import type { Logger } from "./logging/logger.js";
import { validateObjectName } from "./adt/validate.js";

export interface AppDeps {
  provider: ObjectProvider;
  /**
   * Builds a provider with a specific per-request cache policy. Real ADT mode
   * supplies this so the UI can switch between cache-only, cache-first and
   * refresh. Fixture/demo mode can omit it.
   */
  providerForMode?: (mode: CacheMode) => ObjectProvider;
  maxObjects?: number;
  concurrency?: number;
  maxDepth?: number;
  validate?: NameValidator;
  /** True when serving from bundled fixtures instead of the ADT CLI. */
  fixtureMode?: boolean;
  /** Local repository access policy, for status reporting. */
  cacheMode?: CacheMode;
  /** Stable SAP system key, for status reporting (no secrets). */
  systemKey?: string;
  logger?: Logger;
  parseLogger?: Logger;
  slowParseMs?: number;
  slowAnalysisMs?: number;
  /**
   * Reads one object's stored source from the local repository. Returns null
   * when the object is not cached (or was cached metadata-only). Supplied in
   * real ADT mode so the UI content panel can show stored CDS sources.
   */
  sourceReader?: (name: string) => Promise<ObjectSource | null>;
  /**
   * Re-checks the local repository for object definitions — including ones
   * added manually to the storage tree — re-parses stored CDS sources and
   * rebuilds the repository index. Supplied in real ADT mode; fixture mode
   * omits it.
   */
  reloadMetadata?: (names: string[]) => Promise<ReloadMetadataResult>;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "64kb" }));

  const maxObjects = deps.maxObjects ?? DEFAULT_MAX_OBJECTS;
  const concurrency = deps.concurrency ?? DEFAULT_CONCURRENCY;
  const defaultMaxDepth = deps.maxDepth ?? DEFAULT_MAX_DEPTH;
  const validate = deps.validate ?? validateObjectName;
  const logger = deps.logger;

  // Request-scoped correlation. The request ID is also returned to the client
  // so a UI action can be matched with server logs.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId =
      sanitizeCorrelationId(req.header("x-request-id")) ?? randomUUID();
    res.locals.requestId = requestId;
    res.setHeader("x-request-id", requestId);

    const context = { requestId };
    runWithLogContext(context, () => {
      const startedAt = performance.now();
      logger?.debug("HTTP request started", {
        event: "http.request.start",
        requestId,
        method: req.method,
        path: req.path,
      });

      res.on("finish", () => {
        runWithLogContext(context, () => {
          const fields = {
            event: "http.request.finish",
            requestId,
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs: Math.round(performance.now() - startedAt),
          };
          // Health probes are high-frequency; keep them out of the info log.
          if (req.path === "/api/health") {
            logger?.debug("Health request finished", fields);
          } else {
            logger?.info("HTTP request finished", fields);
          }
        });
      });

      next();
    });
  });

  app.get("/api/health", (_req, res) => {
    logger?.debug("Health check", {
      event: "http.health",
      fixtureMode: deps.fixtureMode ?? false,
      cacheMode: deps.cacheMode,
      systemKey: deps.systemKey,
    });
    res.json({
      status: "ok",
      fixtureMode: deps.fixtureMode ?? false,
      cacheMode: deps.cacheMode,
      systemKey: deps.systemKey,
    });
  });

  app.post("/api/analyze", async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<AnalyzeRequest>;
    const name = typeof body.name === "string" ? body.name : "";

    const requestedDepth = typeof body.maxDepth === "number" ? Math.floor(body.maxDepth) : defaultMaxDepth;
    const maxDepth = Math.min(Math.max(requestedDepth, 0), MAX_DEPTH_LIMIT);

    const requestedMode = isCacheMode(body.cacheMode) ? body.cacheMode : undefined;
    const activeMode = requestedMode ?? deps.cacheMode;
    const provider = activeMode && deps.providerForMode ? deps.providerForMode(activeMode) : deps.provider;

    try {
      const result = await analyze(name, {
        provider,
        options: { maxDepth, maxObjects, concurrency },
        validate,
        cache:
          !deps.fixtureMode && activeMode
            ? { mode: activeMode, systemKey: deps.systemKey }
            : deps.cacheMode
              ? { mode: deps.cacheMode, systemKey: deps.systemKey }
              : undefined,
        logger,
        parseLogger: deps.parseLogger,
        slowParseMs: deps.slowParseMs,
        slowAnalysisMs: deps.slowAnalysisMs,
      });
      res.json(result);
    } catch (err) {
      logger?.error("Analysis failed", {
        event: "http.error",
        err,
        status: 500,
        rootObject: name,
      });
      res.status(500).json({
        error: {
          code: "internal-error",
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  });

  app.get("/api/source", async (req: Request, res: Response) => {
    const name = typeof req.query.name === "string" ? req.query.name.trim() : "";
    if (!name) {
      res.status(400).json({
        error: { code: "invalid-name", message: "Query parameter 'name' is required." },
      });
      return;
    }

    const validation = validate(name);
    if (!validation.ok) {
      res.status(400).json({
        error: { code: validation.error?.errorCode ?? "invalid-name", message: validation.error?.message ?? "Invalid object name." },
      });
      return;
    }

    if (!deps.sourceReader) {
      res.status(404).json({
        error: { code: "not-in-cache", message: "Source retrieval is unavailable in this backend mode." },
      });
      return;
    }

    try {
      const source = await deps.sourceReader(name);
      if (!source) {
        res.status(404).json({
          error: {
            code: "not-in-cache",
            message: `No stored source for ${name} in the local repository.`,
          },
        });
        return;
      }
      res.json(source);
    } catch (err) {
      logger?.error("Source read failed", {
        event: "http.error",
        err,
        status: 500,
        object: name,
      });
      res.status(500).json({
        error: {
          code: "internal-error",
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  });

  app.post("/api/reload-metadata", async (req: Request, res: Response) => {
    if (!deps.reloadMetadata) {
      res.status(400).json({
        error: {
          code: "unavailable",
          message: "Metadata reload is unavailable in this backend mode.",
        },
      });
      return;
    }

    const body = (req.body ?? {}) as Partial<{ names: unknown }>;
    const rawNames = Array.isArray(body.names) ? body.names : null;
    if (!rawNames || rawNames.some((name) => typeof name !== "string")) {
      res.status(400).json({
        error: {
          code: "invalid-names",
          message: "Body must contain a 'names' array of object names.",
        },
      });
      return;
    }

    const names = rawNames
      .map((name) => (name as string).trim())
      .filter((name) => name.length > 0)
      .slice(0, 1000);

    try {
      const result = await deps.reloadMetadata(names);
      res.json(result);
    } catch (err) {
      logger?.error("Metadata reload failed", {
        event: "http.error",
        err,
        status: 500,
      });
      res.status(500).json({
        error: {
          code: "internal-error",
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  });

  // JSON body parse errors → 400.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    logger?.warn("Request rejected", {
      event: "http.request.rejected",
      reason: "invalid-json",
      method: req.method,
      path: req.path,
    });
    res.status(400).json({ error: { code: "bad-request", message: err instanceof Error ? err.message : "Bad request" } });
  });

  return app;
}
