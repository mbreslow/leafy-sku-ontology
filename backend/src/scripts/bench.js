import { closeDb, connectDb } from "../db/client.js";
import { runSeed } from "../seed/seedRunner.js";
import { querySkus, getSkuById } from "../services/skuService.js";
import { expandConcept, getConceptDetail } from "../services/taxonomyService.js";

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    runs: sorted.length,
    minMs: Number(sorted[0].toFixed(2)),
    medianMs: Number(sorted[Math.floor(sorted.length / 2)].toFixed(2)),
    p95Ms: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
    avgMs: Number((sum / sorted.length).toFixed(2)),
  };
}

async function measure(fn, warmup = 3, iterations = 20) {
  for (let i = 0; i < warmup; i++) await fn();
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
  }
  return stats(times);
}

async function main() {
  const { db, source } = await connectDb({ allowMemoryFallback: true });
  await runSeed(db, { reset: true });
  const buildInfo = await db.admin().command({ buildInfo: 1 });

  const results = {
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      mongoVersion: buildInfo.version,
      connectionSource: source,
    },
    warmReads: {
      exactSkuLookup: await measure(() => getSkuById(db, "sku:m01:8842", "demo-v1")),
      merchantScopedFilter: await measure(() =>
        querySkus(db, { merchantId: "m01", sourceSkuId: "8842", taxonomyVersion: "demo-v1" }),
      ),
      canonicalProductLookup: await measure(() =>
        querySkus(db, {
          canonicalProductId: "product:heineken-original-330ml-bottle",
          taxonomyVersion: "demo-v1",
        }),
      ),
      categoryExpansionAlcohol6Hops: await measure(() =>
        querySkus(db, {
          conceptId: "alcohol",
          includeDescendants: true,
          hops: 6,
          limit: 50,
          taxonomyVersion: "demo-v1",
        }),
      ),
      neighborhoodFetchSalmonWithLateral: await measure(() =>
        expandConcept(db, "salmon", {
          direction: "descendants",
          hops: 6,
          includeLateral: true,
          taxonomyVersion: "demo-v1",
        }),
      ),
      conceptDetailSalmon: await measure(() => getConceptDetail(db, "salmon", "demo-v1")),
    },
  };

  console.log(JSON.stringify(results, null, 2));
  await closeDb();
}

main().catch(async (err) => {
  console.error("[bench] Failed:", err);
  await closeDb().catch(() => {});
  process.exit(1);
});
