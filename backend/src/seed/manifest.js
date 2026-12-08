import { SEED_SKUS } from "./skusData.js";
import { TAXONOMY_EDGES } from "./taxonomyData.js";

function computeDescendants(rootId, hops = 6) {
  const result = new Set([rootId]);
  let frontier = [rootId];
  for (let d = 0; d < hops && frontier.length > 0; d++) {
    const next = [];
    for (const cur of frontier) {
      for (const e of TAXONOMY_EDGES) {
        if (e.relationshipType === "parent-child" && e.sourceID === cur && !result.has(e.targetID)) {
          result.add(e.targetID);
          next.push(e.targetID);
        }
      }
    }
    frontier = next;
  }
  return result;
}

const alcoholSubtree = computeDescendants("alcohol", 6);
const salmonSubtree = computeDescendants("salmon", 6);
const playSubtree = computeDescendants("play", 6);
const musicalSubtree = computeDescendants("musical", 6);
const standupSubtree = computeDescendants("stand-up-comedy", 6);
const jazzSubtree = computeDescendants("jazz", 6);

export const EXPECTED_MANIFEST = {
  counts: {
    merchants: 40,
    skus: SEED_SKUS.length,
    minConcepts: 25,
    maxConcepts: 100,
    maxHierarchyDepth: 6,
  },
  walkthrough: {
    step1_singleMerchantSku: {
      merchantId: "m01",
      sourceSkuId: "8842",
      expectedSkuId: "sku:m01:8842",
      expectedName: "HEINEKEN BTL",
      reusedSourceSkuId: {
        sourceSkuId: "1001",
        m01SkuId: "sku:m01:1001",
        m06SkuId: "sku:m06:1001",
      },
    },
    step2_canonicalHeinekenBottle: {
      canonicalProductId: "product:heineken-original-330ml-bottle",
      exactExpectedIds: ["sku:m01:8842", "sku:m06:HNK-330-BTL", "sku:m11:BEV-409"],
      excludedIds: ["sku:m03:DRAFT-HNK-16", "sku:m06:HNK-ZERO-330", "sku:m11:BEV-410"],
    },
    step3_alcoholExpansion: {
      conceptId: "alcohol",
      directOnlyIds: SEED_SKUS.filter((s) => s.conceptIds.includes("alcohol"))
        .map((s) => s._id)
        .sort(),
      descendantIds: SEED_SKUS.filter((s) => s.conceptIds.some((c) => alcoholSubtree.has(c)))
        .map((s) => s._id)
        .sort(),
      mustIncludeIds: [
        "sku:m01:8842",
        "sku:m06:HNK-330-BTL",
        "sku:m11:BEV-409",
        "sku:m03:DRAFT-HNK-16",
        "sku:m03:ALC-HOUSE-01",
        "sku:m10:WINE-MER-750",
        "sku:m01:WINE-104",
        "sku:m10:WINE-CAB-750",
        "sku:m02:WINE-209",
      ],
      mustExcludeIds: ["sku:m06:HNK-ZERO-330", "sku:m11:BEV-410", "sku:m06:1001"],
    },
    step4_salmonAndLateralTuna: {
      conceptId: "salmon",
      expectedAncestors: ["food", "entree", "seafood", "fatty-fish"],
      expectedDirectChildren: ["atlantic-salmon"],
      expectedLateralNeighbors: ["tuna"],
      directOnlyIds: SEED_SKUS.filter((s) => s.conceptIds.includes("salmon"))
        .map((s) => s._id)
        .sort(),
      descendantIds: SEED_SKUS.filter((s) => s.conceptIds.some((c) => salmonSubtree.has(c)))
        .map((s) => s._id)
        .sort(),
      mustIncludeIds: ["sku:m01:SAL-GRL", "sku:m04:SAL-BAK", "sku:m04:SAL-WILD-6"],
      mustExcludeIds: ["sku:m04:TUN-SEA", "sku:m01:TUN-TAR"],
    },
    step5_macAndCheeseReview: {
      skuId: "sku:m05:MAC-01",
      expectedSuggestedConceptId: "mac-and-cheese",
    },
    step6_malbecAndHouseSpecial: {
      malbecSkuId: "sku:m10:WINE-MAL-750",
      expectedSuggestedConceptId: "red-wine",
      expectedMissingLabel: "Malbec",
      expectedMissingParentId: "red-wine",
      houseSpecialSkuId: "sku:m02:HS-001",
      expectedAbstained: true,
    },
  },
  semanticExamples: {
    bodegaElectronicsSkuId: "sku:m07:CBL-USBC-1M",
    colaVariantDistinctIds: ["sku:m06:1001", "sku:m06:COLA-DIET-CAN", "sku:m07:COLA-REG-6PK"],
    bundleSkuId: "sku:m08:BND-LUNCH-01",
    headphonesCanonicalMatchIds: ["sku:m12:WH-PRO-BLK", "sku:m13:AUDIO-900-BLK"],
    headphonesRefurbExcludedId: "sku:m14:WH-PRO-BLK-REFURB",
    brokenImageSkuId: "sku:m09:BROKEN-IMG-01",
    experiences: {
      broadwayMusicals: {
        positiveIds: SEED_SKUS.filter(
          (s) =>
            s.conceptIds.some((c) => musicalSubtree.has(c)) &&
            s.attributes?.theaterCircuit === "broadway",
        )
          .map((s) => s._id)
          .sort(),
        negativeIds: ["sku:m15:EXP-BWAY-PLY-01", "sku:m15:EXP-OFFB-COM-01", "sku:m16:EXP-STND-01"],
      },
      broadwayDramas: {
        positiveIds: SEED_SKUS.filter(
          (s) =>
            s.conceptIds.some((c) => playSubtree.has(c)) &&
            s.attributes?.theaterCircuit === "broadway" &&
            Array.isArray(s.attributes?.genres) &&
            s.attributes.genres.includes("drama"),
        )
          .map((s) => s._id)
          .sort(),
        negativeIds: ["sku:m15:EXP-BWAY-MUS-01", "sku:m15:EXP-OFFB-COM-01"],
      },
      offBroadwayComedyPlays: {
        positiveIds: SEED_SKUS.filter(
          (s) =>
            s.conceptIds.some((c) => playSubtree.has(c)) &&
            s.attributes?.theaterCircuit === "off-broadway" &&
            Array.isArray(s.attributes?.genres) &&
            s.attributes.genres.includes("comedy"),
        )
          .map((s) => s._id)
          .sort(),
        negativeIds: ["sku:m16:EXP-STND-01", "sku:m15:EXP-BWAY-PLY-01"],
      },
      standUpComedy: {
        positiveIds: SEED_SKUS.filter((s) => s.conceptIds.some((c) => standupSubtree.has(c)))
          .map((s) => s._id)
          .sort(),
        negativeIds: ["sku:m15:EXP-OFFB-COM-01"],
      },
      liveJazz: {
        positiveIds: SEED_SKUS.filter((s) => s.conceptIds.some((c) => jazzSubtree.has(c)))
          .map((s) => s._id)
          .sort(),
        negativeIds: ["sku:m16:EXP-BLUES-01"],
      },
    },
  },
};
