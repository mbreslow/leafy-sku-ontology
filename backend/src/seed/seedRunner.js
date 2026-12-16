import { ensureCollectionsAndIndexes, validateOntologyIntegrity } from "../db/schema.js";
import { MERCHANTS } from "./merchantsData.js";
import { SEED_SKUS } from "./skusData.js";
import { TAXONOMY_EDGES, TAXONOMY_NODES, TAXONOMY_VERSION } from "./taxonomyData.js";

const SEED_COLLECTIONS = [
  ["taxonomy_nodes", TAXONOMY_NODES],
  ["taxonomy_edges", TAXONOMY_EDGES],
  ["merchant_skus", SEED_SKUS],
];

export async function runIndexes(db) {
  await ensureCollectionsAndIndexes(db);
  return {
    collections: ["merchant_skus", "taxonomy_nodes", "taxonomy_edges", "tagging_reviews"],
    taxonomyVersion: TAXONOMY_VERSION,
  };
}

function validateSeed() {
  validateOntologyIntegrity({
    nodes: TAXONOMY_NODES,
    edges: TAXONOMY_EDGES,
    skus: SEED_SKUS,
    merchants: MERCHANTS,
    taxonomyVersion: TAXONOMY_VERSION,
  });
}

export async function seedEmptyDatabase(db, client) {
  const nodes = db.collection("taxonomy_nodes");
  if (await nodes.findOne({}, { projection: { _id: 1 } })) return false;
  validateSeed();
  await ensureCollectionsAndIndexes(db);

  // Commit an entire initial seed or none of it. Existing documents are never reset by startup.
  return client.withSession((session) => session.withTransaction(async () => {
    if (await nodes.findOne({}, { session, projection: { _id: 1 } })) return false;
    for (const [collection, documents] of SEED_COLLECTIONS) {
      await db.collection(collection).bulkWrite(documents.map((document) => ({
        updateOne: {
          filter: { _id: document._id },
          update: { $setOnInsert: document },
          upsert: true,
        },
      })), { session });
    }
    return true;
  }));
}

export async function runSeed(db, { reset = true } = {}) {
  validateSeed();
  await ensureCollectionsAndIndexes(db);

  if (reset) {
    await Promise.all([
      db.collection("taxonomy_nodes").deleteMany({}),
      db.collection("taxonomy_edges").deleteMany({}),
      db.collection("merchant_skus").deleteMany({}),
      db.collection("tagging_reviews").deleteMany({}),
    ]);
  }

  for (const [collection, documents] of SEED_COLLECTIONS) {
    await db.collection(collection).insertMany(documents, { ordered: true });
  }

  return {
    taxonomyVersion: TAXONOMY_VERSION,
    merchants: MERCHANTS.length,
    concepts: TAXONOMY_NODES.length,
    edges: TAXONOMY_EDGES.length,
    skus: SEED_SKUS.length,
    reviewsCleared: reset,
  };
}
