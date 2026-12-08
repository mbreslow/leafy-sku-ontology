import { sanitizeInspector } from "../db/client.js";
import { MAX_CATALOG_PAGE_SIZE, MAX_HIERARCHY_DEPTH } from "../db/schema.js";
import { MERCHANTS } from "../seed/merchantsData.js";
import { clampHops, expandConcept, resolveBreadcrumbsForConceptIds } from "./taxonomyService.js";

const DB_TIME_LIMIT_MS = 2000;

export async function getCatalogMeta(db, taxonomyVersion) {
  const [canonicalIds, totalSkus] = await Promise.all([
    db
      .collection("merchant_skus")
      .distinct("canonicalProductId", { taxonomyVersion, canonicalProductId: { $ne: null } }),
    db.collection("merchant_skus").countDocuments({ taxonomyVersion }),
  ]);

  return {
    taxonomyVersion,
    merchants: MERCHANTS,
    canonicalProductIds: canonicalIds.sort(),
    totalSkus,
  };
}

export async function getSkuById(db, skuId, taxonomyVersion) {
  const started = performance.now();
  const filter = { _id: skuId, taxonomyVersion };
  const sku = await db.collection("merchant_skus").findOne(filter, { maxTimeMS: DB_TIME_LIMIT_MS });
  if (!sku) return null;

  const breadcrumbs = await resolveBreadcrumbsForConceptIds(db, sku.conceptIds, taxonomyVersion);
  const elapsedMs = Number((performance.now() - started).toFixed(2));

  return {
    sku: {
      ...sku,
      resolvedTags: (sku.conceptIds || []).map((cid) => ({
        conceptId: cid,
        label: breadcrumbs[cid]?.at(-1)?.label || cid,
        breadcrumb: breadcrumbs[cid] || [{ id: cid, label: cid }],
      })),
    },
    inspector: sanitizeInspector({
      operation: "getSkuById",
      collection: "merchant_skus",
      filter,
      consultedConceptIds: sku.conceptIds || [],
      elapsedMs,
    }),
  };
}

export async function querySkus(
  db,
  {
    merchantId,
    sourceSkuId,
    canonicalProductId,
    conceptId,
    includeDescendants = false,
    hops = MAX_HIERARCHY_DEPTH,
    theaterCircuit,
    genre,
    preparation,
    condition,
    search,
    limit = 25,
    cursor,
    taxonomyVersion,
  },
) {
  const started = performance.now();
  const clampedLimit = Math.max(1, Math.min(MAX_CATALOG_PAGE_SIZE, Number(limit) || 25));
  const clampedHops = clampHops(hops, MAX_HIERARCHY_DEPTH);

  const filter = { taxonomyVersion };
  const attributeFilters = {};
  let expansion = null;
  let consultedConceptIds = [];

  if (merchantId) {
    filter.merchantId = merchantId;
  }
  if (sourceSkuId) {
    filter.sourceSkuId = sourceSkuId;
  }
  if (canonicalProductId) {
    filter.canonicalProductId = canonicalProductId;
  }

  if (conceptId) {
    if (includeDescendants) {
      expansion = await expandConcept(db, conceptId, {
        direction: "descendants",
        hops: clampedHops,
        includeLateral: false,
        taxonomyVersion,
      });
      if (!expansion) {
        return {
          notFoundConcept: conceptId,
        };
      }
      consultedConceptIds = expansion.hierarchyConceptIds;
      filter.conceptIds = { $in: consultedConceptIds };
    } else {
      const exists = await db
        .collection("taxonomy_nodes")
        .findOne({ _id: conceptId, taxonomyVersion }, { maxTimeMS: DB_TIME_LIMIT_MS });
      if (!exists) {
        return {
          notFoundConcept: conceptId,
        };
      }
      consultedConceptIds = [conceptId];
      filter.conceptIds = conceptId;
    }
  }

  if (theaterCircuit) {
    filter["attributes.theaterCircuit"] = theaterCircuit;
    attributeFilters.theaterCircuit = theaterCircuit;
  }
  if (genre) {
    filter["attributes.genres"] = genre;
    attributeFilters.genre = genre;
  }
  if (preparation) {
    filter["attributes.preparation"] = preparation;
    attributeFilters.preparation = preparation;
  }
  if (condition) {
    filter["attributes.condition"] = condition;
    attributeFilters.condition = condition;
  }
  if (search && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = { $regex: escaped, $options: "i" };
    filter.$or = [{ name: rx }, { description: rx }, { sourceSkuId: rx }];
  }

  const totalCount = await db
    .collection("merchant_skus")
    .countDocuments(filter, { maxTimeMS: DB_TIME_LIMIT_MS });

  const pageFilter = cursor ? { $and: [filter, { _id: { $gt: cursor } }] } : filter;
  const rows = await db
    .collection("merchant_skus")
    .find(pageFilter, { maxTimeMS: DB_TIME_LIMIT_MS })
    .sort({ _id: 1 })
    .limit(clampedLimit + 1)
    .toArray();

  const hasMore = rows.length > clampedLimit;
  const items = hasMore ? rows.slice(0, clampedLimit) : rows;
  const nextCursor = hasMore ? items[items.length - 1]._id : null;
  const truncated = Boolean(expansion?.truncated) || hasMore;

  // Resolve breadcrumbs for displayed SKUs
  const allTagIds = [...new Set(items.flatMap((s) => s.conceptIds || []))];
  const breadcrumbs = await resolveBreadcrumbsForConceptIds(db, allTagIds, taxonomyVersion);

  const enrichedItems = items.map((sku) => {
    const resolvedTags = (sku.conceptIds || []).map((cid) => ({
      conceptId: cid,
      label: breadcrumbs[cid]?.at(-1)?.label || cid,
      breadcrumb: breadcrumbs[cid] || [{ id: cid, label: cid }],
    }));

    const explanationPaths = [];
    if (conceptId) {
      for (const cid of sku.conceptIds || []) {
        if (consultedConceptIds.includes(cid)) {
          if (cid === conceptId) {
            explanationPaths.push({
              matchType: "direct",
              matchedTagId: cid,
              path: breadcrumbs[cid]?.slice(-1) || [{ id: cid, label: cid }],
            });
          } else if (expansion?.paths?.[cid]) {
            explanationPaths.push({
              matchType: "descendant",
              matchedTagId: cid,
              path: expansion.paths[cid],
            });
          }
        }
      }
    }

    return {
      ...sku,
      resolvedTags,
      matchExplanation: {
        hierarchyPaths: explanationPaths,
        canonicalProductMatch: canonicalProductId ? sku.canonicalProductId === canonicalProductId : false,
        attributeFiltersApplied: Object.keys(attributeFilters).length > 0 ? attributeFilters : null,
      },
    };
  });

  const elapsedMs = Number((performance.now() - started).toFixed(2));

  return {
    items: enrichedItems,
    totalCount,
    returnedCount: enrichedItems.length,
    limit: clampedLimit,
    hasMore,
    nextCursor,
    truncated,
    inspector: sanitizeInspector({
      operation: "querySkus",
      collection: "merchant_skus",
      mqlFilter: pageFilter,
      sort: { _id: 1 },
      categoryExpansion: expansion
        ? {
            selectedConceptId: conceptId,
            includeDescendants: true,
            hops: clampedHops,
            pipeline: expansion.inspector.pipeline,
            edgeFilter: { relationshipType: "parent-child", taxonomyVersion },
            lateralExcluded: true,
          }
        : conceptId
          ? {
              selectedConceptId: conceptId,
              includeDescendants: false,
              hops: 0,
              pipeline: null,
              lateralExcluded: true,
            }
          : null,
      attributeFilters,
      consultedConceptIds,
      evidencePaths: enrichedItems.slice(0, 10).map((s) => ({
        skuId: s._id,
        paths: s.matchExplanation.hierarchyPaths,
      })),
      limits: {
        pageCap: MAX_CATALOG_PAGE_SIZE,
        requestedLimit: clampedLimit,
        maxHops: MAX_HIERARCHY_DEPTH,
        dbTimeLimitMs: DB_TIME_LIMIT_MS,
      },
      totalCount,
      returnedCount: enrichedItems.length,
      hasMore,
      truncated,
      elapsedMs,
    }),
  };
}
