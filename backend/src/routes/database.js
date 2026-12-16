import { Router } from "express";

function response(status, extra) {
  return { status, canStart: status === "paused", ...extra };
}

export function createDatabaseRouter(readiness, atlas) {
  const router = Router();
  let inspection;
  let resume;
  let cached;
  let cacheUntil = 0;

  function cache(result, duration = 5000) {
    cached = result;
    cacheUntil = Date.now() + duration;
    return result;
  }

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (req, res, next) => {
    try {
      if (await readiness.check()) return res.json(response("ready"));
      if (!atlas.configured) return res.json(response("unavailable"));
      if (resume) return res.json(response("starting"));
      if (Date.now() < cacheUntil) return res.json(cached);
      inspection ??= atlas.inspect()
        .then((status) => cache(response(status)))
        .catch(() => cache(response("unavailable", { atlasStatusUnavailable: true }), 15000))
        .finally(() => { inspection = null; });
      return res.json(await inspection);
    } catch (error) {
      next(error);
    }
  });

  router.post("/start", async (req, res) => {
    // A cross-origin form cannot submit this header; the existing CORS policy governs browser callers.
    if (req.get("X-Demo-Action") !== "start-atlas") {
      return res.status(403).json({ error: "Start must be requested from the demo." });
    }
    if (!atlas.configured) {
      return res.status(404).json({ error: "Atlas cluster start is not configured." });
    }
    try {
      if (await readiness.check()) return res.json(response("ready"));
      if (resume) return res.json(response("starting"));
      if (cached?.status === "starting" && Date.now() < cacheUntil) {
        return res.json(cached);
      }
      resume = (async () => {
        await inspection;
        const status = await atlas.resume();
        return cache(response(status), status === "starting" ? 15000 : 5000);
      })();
      try {
        return res.json(await resume);
      } finally {
        resume = null;
      }
    } catch {
      cacheUntil = 0;
      return res.status(502).json({ error: "Atlas could not start the cluster. Check API access and permissions, then try again." });
    }
  });
  return router;
}
