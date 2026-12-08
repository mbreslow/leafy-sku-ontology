import { ensureCollectionsAndIndexes, validateOntologyIntegrity } from "../db/schema.js";
import { MERCHANTS } from "./merchantsData.js";
import { SEED_SKUS } from "./skusData.js";
import { TAXONOMY_EDGES, TAXONOMY_NODES, TAXONOMY_VERSION } from "./taxonomyData.js";

export async function runIndexes(db) {
  await ensureCollectionsAndIndexes(db);
  return {
    collections: ["merchant_skus", "taxonomy_nodes", "taxonomy_edges", "tagging_reviews"],
    taxonomyVersion: TAXONOMY_VERSION,
  };
}

export async function runSeed(db, { reset = true } = {}) {
  validateOntologyIntegrity({
    nodes: TAXONOMY_NODES,
    edges: TAXONOMY_EDGES,
    skus: SEED_SKUS,
    merchants: MERCHANTS,
    taxonomyVersion: TAXONOMY_VERSION,
  });

  await ensureCollectionsAndIndexes(db);

  if (reset) {
    await Promise.all([
      db.collection("taxonomy_nodes").deleteMany({}),
      db.collection("taxonomy_edges").deleteMany({}),
      db.collection("merchant_skus").deleteMany({}),
      db.collection("tagging_reviews").deleteMany({}),
    ]);
  }

  await db.collection("taxonomy_nodes").insertMany(TAXONOMY_NODES, { ordered: true });
  await db.collection("taxonomy_edges").insertMany(TAXONOMY_EDGES, { ordered: true });
  await db.collection("merchant_skus").insertMany(SEED_SKUS, { ordered: true });

  return {
    taxonomyVersion: TAXONOMY_VERSION,
    merchants: MERCHANTS.length,
    concepts: TAXONOMY_NODES.length,
    edges: TAXONOMY_EDGES.length,
    skus: SEED_SKUS.length,
    reviewsCleared: reset,
  };
}
