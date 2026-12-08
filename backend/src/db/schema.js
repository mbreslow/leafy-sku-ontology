export const MAX_ONTOLOGY_NODES = 100;
export const MAX_HIERARCHY_DEPTH = 6;
export const MAX_CATALOG_PAGE_SIZE = 50;

export const COLLECTION_SCHEMAS = {
  merchant_skus: {
    bsonType: "object",
    required: [
      "_id",
      "merchantId",
      "sourceSkuId",
      "name",
      "description",
      "imageLinks",
      "attributes",
      "sourceMetadata",
      "conceptIds",
      "tagStatus",
      "taxonomyVersion",
      "updatedAt",
    ],
    properties: {
      _id: { bsonType: "string" },
      merchantId: { bsonType: "string", minLength: 1 },
      sourceSkuId: { bsonType: "string", minLength: 1 },
      canonicalProductId: { bsonType: ["string", "null"] },
      name: { bsonType: "string", minLength: 1 },
      description: { bsonType: "string" },
      imageLinks: {
        bsonType: "array",
        maxItems: 10,
        items: { bsonType: "string" },
      },
      attributes: { bsonType: "object" },
      sourceMetadata: { bsonType: "object" },
      conceptIds: {
        bsonType: "array",
        maxItems: 20,
        items: { bsonType: "string" },
      },
      tagStatus: {
        enum: ["accepted", "untagged", "pending_review", "abstained"],
      },
      taxonomyVersion: { bsonType: "string", minLength: 1 },
      updatedAt: { bsonType: "string" },
    },
  },
  taxonomy_nodes: {
    bsonType: "object",
    required: ["_id", "label", "synonyms", "description", "taxonomyVersion"],
    properties: {
      _id: { bsonType: "string", minLength: 1 },
      label: { bsonType: "string", minLength: 1 },
      synonyms: {
        bsonType: "array",
        items: { bsonType: "string" },
      },
      description: { bsonType: "string" },
      taxonomyVersion: { bsonType: "string", minLength: 1 },
    },
  },
  taxonomy_edges: {
    bsonType: "object",
    required: ["_id", "sourceID", "targetID", "relationshipType", "taxonomyVersion"],
    properties: {
      _id: { bsonType: "string", minLength: 1 },
      sourceID: { bsonType: "string", minLength: 1 },
      targetID: { bsonType: "string", minLength: 1 },
      relationshipType: { enum: ["parent-child", "related-to"] },
      taxonomyVersion: { bsonType: "string", minLength: 1 },
    },
  },
  tagging_reviews: {
    bsonType: "object",
    required: [
      "_id",
      "skuId",
      "taxonomyVersion",
      "mode",
      "status",
      "inputSnapshot",
      "candidateIds",
      "suggestions",
      "uncertainty",
      "missingConceptProposals",
      "createdAt",
      "updatedAt",
    ],
    properties: {
      _id: { bsonType: "string", minLength: 1 },
      skuId: { bsonType: "string", minLength: 1 },
      taxonomyVersion: { bsonType: "string", minLength: 1 },
      mode: { enum: ["live", "replay"] },
      status: { enum: ["pending", "reviewed"] },
      inputSnapshot: { bsonType: "object" },
      candidateIds: {
        bsonType: "array",
        maxItems: 10,
        items: { bsonType: "string" },
      },
      suggestions: { bsonType: "array", maxItems: 5 },
      uncertainty: { enum: ["low", "medium", "high"] },
      missingConceptProposals: { bsonType: "array", maxItems: 3 },
      createdAt: { bsonType: "string" },
      updatedAt: { bsonType: "string" },
    },
  },
};

export async function ensureCollectionsAndIndexes(db) {
  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));

  for (const [name, schema] of Object.entries(COLLECTION_SCHEMAS)) {
    const validator = { $jsonSchema: schema };
    if (!existing.has(name)) {
      await db.createCollection(name, {
        validator,
        validationLevel: "strict",
        validationAction: "error",
      });
    } else {
      await db.command({
        collMod: name,
        validator,
        validationLevel: "strict",
        validationAction: "error",
      });
    }
  }

  const dropIfPresent = async (collName, indexNames) => {
    const existingIdx = await db
      .collection(collName)
      .listIndexes()
      .toArray()
      .catch(() => []);
    const names = new Set(existingIdx.map((i) => i.name));
    for (const idxName of indexNames) {
      if (names.has(idxName)) {
        await db.collection(collName).dropIndex(idxName).catch(() => {});
      }
    }
  };

  await dropIfPresent("merchant_skus", ["idx_canonical_merchant", "idx_version_concepts_merchant"]);
  await dropIfPresent("taxonomy_edges", ["idx_edge_source_traversal", "idx_edge_target_traversal"]);
  await dropIfPresent("tagging_reviews", ["idx_review_sku_status"]);

  await db.collection("merchant_skus").createIndexes([
    {
      key: { merchantId: 1, sourceSkuId: 1 },
      unique: true,
      name: "uniq_merchant_source_sku",
    },
    {
      key: { taxonomyVersion: 1, canonicalProductId: 1, _id: 1 },
      partialFilterExpression: { canonicalProductId: { $type: "string" } },
      name: "idx_version_canonical_id",
    },
    {
      key: { taxonomyVersion: 1, conceptIds: 1, _id: 1 },
      name: "idx_version_concepts_id",
    },
    {
      key: { taxonomyVersion: 1, tagStatus: 1, _id: 1 },
      name: "idx_version_tagstatus_id",
    },
    {
      key: { taxonomyVersion: 1, _id: 1 },
      name: "idx_version_id",
    },
  ]);

  await db.collection("taxonomy_nodes").createIndexes([
    {
      key: { taxonomyVersion: 1, label: 1 },
      name: "idx_node_version_label",
    },
  ]);

  // Non-redundant ESR / covered traversal indexes:
  // uniq_edge_version_rel_endpoints already serves forward (sourceID) $graphLookup as its prefix.
  await db.collection("taxonomy_edges").createIndexes([
    {
      key: { taxonomyVersion: 1, relationshipType: 1, sourceID: 1, targetID: 1 },
      unique: true,
      name: "uniq_edge_version_rel_endpoints",
    },
    {
      key: { taxonomyVersion: 1, relationshipType: 1, targetID: 1, sourceID: 1 },
      name: "idx_edge_target_covered_traversal",
    },
  ]);

  await db.collection("tagging_reviews").createIndexes([
    {
      key: { taxonomyVersion: 1, createdAt: -1 },
      name: "idx_review_version_recent",
    },
    {
      key: { skuId: 1, status: 1, createdAt: -1 },
      name: "idx_review_sku_status_recent",
    },
  ]);

  await ensureSearchIndexes(db);
}

export async function ensureSearchIndexes(db) {
  await ensureSearchIndexesFor(db, "taxonomy_nodes", taxonomySearchIndexes());
  await ensureSearchIndexesFor(db, "merchant_skus", merchantSkuSearchIndexes());
}

function taxonomySearchIndexes() {
  return [
    {
      name: "taxonomy_search",
      type: "search",
      definition: {
        mappings: {
          dynamic: false,
          fields: {
            taxonomyVersion: { type: "token" },
            _id: { type: "token" },
            label: { type: "string" },
            synonyms: { type: "string" },
            description: { type: "string" },
          },
        },
      },
    },
    {
      name: "taxonomy_vector_search",
      type: "vectorSearch",
      definition: {
        fields: [
          {
            type: "autoEmbed",
            modality: "text",
            path: "description",
            model: "voyage-4",
          },
          {
            type: "filter",
            path: "taxonomyVersion",
          },
          {
            type: "filter",
            path: "_id",
          },
        ],
      },
    },
  ];
}

// Atlas Search (text) and Vector Search (autoEmbed) indexes on merchant_skus.
// Text fields are mapped explicitly (dynamic: false). Vector filter fields are the
// structured facets/scopes that $vectorSearch can prefilter on.
export function merchantSkuSearchIndexes() {
  return [
    {
      name: "sku_search",
      type: "search",
      definition: {
        mappings: {
          dynamic: false,
          fields: {
            name: { type: "string" },
            description: { type: "string" },
            sourceSkuId: { type: "string" },
            attributes: {
              type: "document",
              fields: {
                brand: { type: "string" },
              },
            },
          },
        },
      },
    },
    {
      name: "sku_vector_search",
      type: "vectorSearch",
      definition: {
        fields: [
          {
            type: "autoEmbed",
            modality: "text",
            path: "description",
            model: "voyage-4",
          },
          { type: "filter", path: "taxonomyVersion" },
          { type: "filter", path: "merchantId" },
          { type: "filter", path: "sourceSkuId" },
          { type: "filter", path: "canonicalProductId" },
          { type: "filter", path: "conceptIds" },
          { type: "filter", path: "attributes.brand" },
          { type: "filter", path: "attributes.packaging" },
          { type: "filter", path: "attributes.theaterCircuit" },
          { type: "filter", path: "attributes.genres" },
          { type: "filter", path: "attributes.preparation" },
          { type: "filter", path: "attributes.condition" },
        ],
      },
    },
  ];
}

async function ensureSearchIndexesFor(db, collName, desired) {
  const coll = db.collection(collName);
  let existingNames = new Set();
  try {
    const existing = await coll.listSearchIndexes().toArray();
    existingNames = new Set(existing.map((idx) => idx.name));
  } catch {
    // Non-Atlas deployment (e.g. local MongoMemoryReplSet) — skip Atlas Search index creation
    return;
  }

  for (const idx of desired) {
    if (!existingNames.has(idx.name)) {
      await coll.createSearchIndex(idx);
    }
  }
}

// Atlas builds search indexes asynchronously (autoEmbed vector indexes take longer).
// Queries against a non-READY index fail, so callers that query right after creating
// indexes should wait here first. No-op on non-Atlas deployments.
export async function waitForSearchIndexes(
  db,
  { timeoutMs = 15 * 60 * 1000, pollMs = 5000, onStatus = () => {} } = {},
) {
  const targets = [
    ["taxonomy_nodes", taxonomySearchIndexes()],
    ["merchant_skus", merchantSkuSearchIndexes()],
  ];
  const deadline = Date.now() + timeoutMs;

  for (const [collName, defs] of targets) {
    const coll = db.collection(collName);
    try {
      await coll.listSearchIndexes().toArray();
    } catch {
      return { skipped: true, reason: "Atlas Search not available on this deployment" };
    }

    for (const { name } of defs) {
      for (;;) {
        const idx = (await coll.listSearchIndexes(name).toArray())[0];
        if (!idx) {
          throw new Error(`Search index '${name}' not found on ${collName}.`);
        }
        onStatus({ collection: collName, name, status: idx.status });
        if (idx.status === "READY") break;
        if (idx.status === "FAILED") {
          throw new Error(`Search index '${name}' on ${collName} failed to build.`);
        }
        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for '${name}' on ${collName} (status ${idx.status}).`);
        }
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
    }
  }
  return { ready: true };
}

export function validateOntologyIntegrity({
  nodes,
  edges,
  skus = [],
  merchants = [],
  taxonomyVersion = "demo-v1",
}) {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    throw new Error("Taxonomy must contain at least one node.");
  }
  if (nodes.length > MAX_ONTOLOGY_NODES) {
    throw new Error(
      `Taxonomy node count (${nodes.length}) exceeds cap of ${MAX_ONTOLOGY_NODES}.`,
    );
  }

  const nodeMap = new Map();
  for (const node of nodes) {
    if (node.taxonomyVersion !== taxonomyVersion) {
      throw new Error(
        `Node '${node._id}' has taxonomyVersion '${node.taxonomyVersion}', expected '${taxonomyVersion}'.`,
      );
    }
    if (nodeMap.has(node._id)) {
      throw new Error(`Duplicate taxonomy node ID '${node._id}'.`);
    }
    nodeMap.set(node._id, node);
  }

  const edgeKeys = new Set();
  const parentMap = new Map();
  const childrenMap = new Map();

  for (const edge of edges) {
    if (edge.taxonomyVersion !== taxonomyVersion) {
      throw new Error(
        `Edge '${edge._id}' has taxonomyVersion '${edge.taxonomyVersion}', expected '${taxonomyVersion}'.`,
      );
    }
    if (!nodeMap.has(edge.sourceID)) {
      throw new Error(`Edge '${edge._id}' references missing sourceID '${edge.sourceID}'.`);
    }
    if (!nodeMap.has(edge.targetID)) {
      throw new Error(`Edge '${edge._id}' references missing targetID '${edge.targetID}'.`);
    }
    if (edge.sourceID === edge.targetID) {
      throw new Error(`Self-link detected on '${edge.sourceID}' in edge '${edge._id}'.`);
    }

    const edgeKey = `${edge.taxonomyVersion}|${edge.relationshipType}|${edge.sourceID}|${edge.targetID}`;
    if (edgeKeys.has(edgeKey)) {
      throw new Error(`Duplicate edge detected: ${edgeKey}`);
    }
    edgeKeys.add(edgeKey);

    if (edge.relationshipType === "parent-child") {
      if (parentMap.has(edge.targetID)) {
        throw new Error(
          `Multiple parents for concept '${edge.targetID}': '${parentMap.get(edge.targetID)}' and '${edge.sourceID}'.`,
        );
      }
      parentMap.set(edge.targetID, edge.sourceID);
      if (!childrenMap.has(edge.sourceID)) childrenMap.set(edge.sourceID, []);
      childrenMap.get(edge.sourceID).push(edge.targetID);
    } else if (edge.relationshipType === "related-to") {
      if (!(edge.sourceID < edge.targetID)) {
        throw new Error(
          `Lateral edge '${edge._id}' must store sorted endpoints (sourceID < targetID), got '${edge.sourceID}' -> '${edge.targetID}'.`,
        );
      }
    } else {
      throw new Error(`Unsupported relationshipType '${edge.relationshipType}' on '${edge._id}'.`);
    }
  }

  // Cycle and max-depth check over parent-child edges
  const roots = nodes.filter((n) => !parentMap.has(n._id)).map((n) => n._id);
  const visited = new Set();

  function dfs(nodeId, depth, stack) {
    if (stack.has(nodeId)) {
      throw new Error(`Hierarchy cycle detected involving '${nodeId}'.`);
    }
    if (depth > MAX_HIERARCHY_DEPTH) {
      throw new Error(
        `Hierarchy depth ${depth} at '${nodeId}' exceeds max ${MAX_HIERARCHY_DEPTH} edges.`,
      );
    }
    visited.add(nodeId);
    stack.add(nodeId);
    for (const childId of childrenMap.get(nodeId) || []) {
      dfs(childId, depth + 1, stack);
    }
    stack.delete(nodeId);
  }

  for (const rootId of roots) {
    dfs(rootId, 0, new Set());
  }

  if (visited.size !== nodes.length) {
    const unreached = nodes.filter((n) => !visited.has(n._id)).map((n) => n._id);
    throw new Error(`Hierarchy cycle or disconnected loop detected for: ${unreached.join(", ")}`);
  }

  // Validate SKUs if supplied
  const merchantSet = new Set(merchants.map((m) => m.merchantId));
  const skuIds = new Set();
  const merchantSourcePairs = new Set();

  for (const sku of skus) {
    if (sku.taxonomyVersion !== taxonomyVersion) {
      throw new Error(
        `SKU '${sku._id}' has taxonomyVersion '${sku.taxonomyVersion}', expected '${taxonomyVersion}'.`,
      );
    }
    if (skuIds.has(sku._id)) {
      throw new Error(`Duplicate SKU _id '${sku._id}'.`);
    }
    skuIds.add(sku._id);

    const pair = `${sku.merchantId}|${sku.sourceSkuId}`;
    if (merchantSourcePairs.has(pair)) {
      throw new Error(`Duplicate merchant/sourceSkuId pair '${pair}'.`);
    }
    merchantSourcePairs.add(pair);

    if (merchantSet.size > 0 && !merchantSet.has(sku.merchantId)) {
      throw new Error(`SKU '${sku._id}' references unknown merchantId '${sku.merchantId}'.`);
    }
    for (const cid of sku.conceptIds || []) {
      if (!nodeMap.has(cid)) {
        throw new Error(`SKU '${sku._id}' references unknown conceptId '${cid}'.`);
      }
    }
  }
}
