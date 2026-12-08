import { Router } from "express";
import { getConfig } from "../config.js";
import { getDb } from "../db/client.js";
import { expandConcept, getConceptDetail, getTaxonomyTree } from "../services/taxonomyService.js";

const router = Router();

router.get("/tree", async (req, res, next) => {
  try {
    const db = getDb();
    const { taxonomyVersion } = getConfig();
    const tree = await getTaxonomyTree(db, taxonomyVersion);
    res.json(tree);
  } catch (err) {
    next(err);
  }
});

router.get("/:id/expand", async (req, res, next) => {
  try {
    const db = getDb();
    const { taxonomyVersion } = getConfig();
    const id = decodeURIComponent(req.params.id);
    const direction = req.query.direction === "ancestors" ? "ancestors" : "descendants";
    const hops = req.query.hops;
    const includeLateral = req.query.includeLateral === "true" || req.query.includeLateral === "1";

    const result = await expandConcept(db, id, {
      direction,
      hops,
      includeLateral,
      taxonomyVersion,
    });
    if (!result) {
      return res.status(404).json({ error: `Concept '${id}' not found.` });
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const db = getDb();
    const { taxonomyVersion } = getConfig();
    const id = decodeURIComponent(req.params.id);
    const detail = await getConceptDetail(db, id, taxonomyVersion);
    if (!detail) {
      return res.status(404).json({ error: `Concept '${id}' not found.` });
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

export default router;
