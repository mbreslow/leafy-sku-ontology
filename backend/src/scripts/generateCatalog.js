import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getConfig } from "../config.js";
import { validateOntologyIntegrity } from "../db/schema.js";
import { MERCHANTS, MERCHANT_MAP } from "../seed/merchantsData.js";
import { CORE_FIXTURES } from "../seed/skusData.js";
import {
  TAXONOMY_EDGES,
  TAXONOMY_NODES,
  TAXONOMY_VERSION,
} from "../seed/taxonomyData.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GENERATED_PATH = path.resolve(__dirname, "../seed/generatedSkus.json");
const DEFAULT_MODEL = "gpt-6-luna";
const DEFAULT_BATCH_SIZE = 25;
const DEFAULT_CONCURRENCY = 8;
const DEFAULT_TARGET = 3200;

const VERTICAL_CONCEPTS = {
  restaurant: [
    "entree", "seafood", "fatty-fish", "salmon", "atlantic-salmon", "tuna",
    "shellfish", "shrimp", "oysters", "poultry", "beef", "pasta", "mac-and-cheese",
    "spaghetti", "desserts", "cake", "appetizers", "salads", "snack", "potato-chips",
    "beer", "lager", "ipa", "stout", "wine", "red-wine", "merlot",
    "cabernet-sauvignon", "white-wine", "chardonnay", "sauvignon-blanc",
    "sparkling-wine", "spirits", "whiskey", "gin", "non-alcoholic-beverage",
    "non-alcoholic-beer", "soft-drink", "cola", "coffee", "tea", "sparkling-water",
  ],
  bodega: [
    "soft-drink", "cola", "coffee", "tea", "sparkling-water", "non-alcoholic-beverage",
    "non-alcoholic-beer", "lager", "ipa", "snack", "chips", "potato-chips",
    "pretzels", "nuts", "mac-and-cheese", "food", "household", "cleaning-supplies",
    "dishwashing-liquid", "laundry-detergent", "surface-cleaner", "paper-goods",
    "paper-towels", "bath-tissue", "charging-cables", "wall-chargers", "power-banks",
    "phone-cases", "headphones", "earbuds",
  ],
  wine_beverage: [
    "wine", "red-wine", "merlot", "cabernet-sauvignon", "white-wine", "chardonnay",
    "sauvignon-blanc", "sparkling-wine", "beer", "lager", "ipa", "stout",
    "spirits", "whiskey", "gin", "non-alcoholic-beer", "non-alcoholic-beverage",
    "soft-drink", "cola", "sparkling-water", "tea", "coffee", "snack",
    "potato-chips", "pretzels", "nuts",
  ],
  electronics: [
    "electronics", "audio", "headphones", "wireless-headphones", "earbuds",
    "portable-speakers", "accessories", "cables", "charging-cables", "chargers",
    "wall-chargers", "power-banks", "phone-cases", "wearables", "smartwatches",
    "fitness-trackers", "snack", "cola",
  ],
  experiences: [
    "experience", "performing-arts", "theater", "musical", "play", "comedy",
    "stand-up-comedy", "improv-comedy", "dance", "opera", "live-music", "jazz",
    "bebop", "blues", "rock", "indie-rock", "classical", "hip-hop", "electronic",
    "folk", "pop", "tours", "walking-tours", "food-tours", "museums",
    "art-museums", "history-museums",
  ],
};

function getVerticalKey(merchantType) {
  if (merchantType === "restaurant" || merchantType === "restaurant_bar") return "restaurant";
  if (merchantType === "bodega" || merchantType === "convenience_store") return "bodega";
  if (merchantType === "wine_shop" || merchantType === "beverage_retailer") return "wine_beverage";
  if (merchantType === "electronics_store") return "electronics";
  return "experiences";
}

function pickImageForConcept(conceptId, vertical) {
  const map = {
    beer: "/assets/heineken-draft-demo.svg",
    lager: "/assets/heineken-bottle-demo.svg",
    ipa: "/assets/heineken-draft-demo.svg",
    stout: "/assets/heineken-draft-demo.svg",
    "non-alcoholic-beer": "/assets/heineken-zero-demo.svg",
    "non-alcoholic-beverage": "/assets/heineken-zero-demo.svg",
    "sparkling-water": "/assets/heineken-zero-demo.svg",
    tea: "/assets/heineken-zero-demo.svg",
    coffee: "/assets/heineken-zero-demo.svg",
    "soft-drink": "/assets/soda-cola-demo.svg",
    cola: "/assets/soda-cola-demo.svg",
    wine: "/assets/wine-red-demo.svg",
    "red-wine": "/assets/wine-red-demo.svg",
    merlot: "/assets/wine-red-demo.svg",
    "cabernet-sauvignon": "/assets/wine-red-demo.svg",
    "white-wine": "/assets/wine-red-demo.svg",
    chardonnay: "/assets/wine-red-demo.svg",
    "sauvignon-blanc": "/assets/wine-red-demo.svg",
    "sparkling-wine": "/assets/wine-red-demo.svg",
    spirits: "/assets/wine-red-demo.svg",
    whiskey: "/assets/wine-red-demo.svg",
    gin: "/assets/wine-red-demo.svg",
    salmon: "/assets/salmon-dish-demo.svg",
    "atlantic-salmon": "/assets/salmon-dish-demo.svg",
    "fatty-fish": "/assets/salmon-dish-demo.svg",
    tuna: "/assets/tuna-dish-demo.svg",
    seafood: "/assets/tuna-dish-demo.svg",
    shellfish: "/assets/tuna-dish-demo.svg",
    shrimp: "/assets/tuna-dish-demo.svg",
    oysters: "/assets/tuna-dish-demo.svg",
    pasta: "/assets/mac-and-cheese-demo.svg",
    "mac-and-cheese": "/assets/mac-and-cheese-demo.svg",
    spaghetti: "/assets/mac-and-cheese-demo.svg",
    snack: "/assets/chips-demo.svg",
    chips: "/assets/chips-demo.svg",
    "potato-chips": "/assets/chips-demo.svg",
    pretzels: "/assets/chips-demo.svg",
    nuts: "/assets/chips-demo.svg",
    household: "/assets/household-soap-demo.svg",
    "cleaning-supplies": "/assets/household-soap-demo.svg",
    "dishwashing-liquid": "/assets/household-soap-demo.svg",
    "laundry-detergent": "/assets/household-soap-demo.svg",
    "surface-cleaner": "/assets/household-soap-demo.svg",
    "paper-goods": "/assets/household-soap-demo.svg",
    "paper-towels": "/assets/household-soap-demo.svg",
    "bath-tissue": "/assets/household-soap-demo.svg",
    audio: "/assets/headphones-demo.svg",
    headphones: "/assets/headphones-demo.svg",
    "wireless-headphones": "/assets/headphones-demo.svg",
    earbuds: "/assets/headphones-demo.svg",
    "portable-speakers": "/assets/headphones-demo.svg",
    cables: "/assets/usbc-cable-demo.svg",
    "charging-cables": "/assets/usbc-cable-demo.svg",
    chargers: "/assets/wall-charger-demo.svg",
    "wall-chargers": "/assets/wall-charger-demo.svg",
    "power-banks": "/assets/wall-charger-demo.svg",
    "phone-cases": "/assets/wall-charger-demo.svg",
    accessories: "/assets/wall-charger-demo.svg",
    wearables: "/assets/smartwatch-demo.svg",
    smartwatches: "/assets/smartwatch-demo.svg",
    "fitness-trackers": "/assets/smartwatch-demo.svg",
    theater: "/assets/theater-ticket-demo.svg",
    musical: "/assets/theater-ticket-demo.svg",
    play: "/assets/theater-ticket-demo.svg",
    comedy: "/assets/theater-ticket-demo.svg",
    "stand-up-comedy": "/assets/theater-ticket-demo.svg",
    "improv-comedy": "/assets/theater-ticket-demo.svg",
    dance: "/assets/theater-ticket-demo.svg",
    opera: "/assets/theater-ticket-demo.svg",
    "performing-arts": "/assets/theater-ticket-demo.svg",
    "live-music": "/assets/live-music-demo.svg",
    jazz: "/assets/live-music-demo.svg",
    bebop: "/assets/live-music-demo.svg",
    blues: "/assets/live-music-demo.svg",
    rock: "/assets/live-music-demo.svg",
    "indie-rock": "/assets/live-music-demo.svg",
    classical: "/assets/live-music-demo.svg",
    "hip-hop": "/assets/live-music-demo.svg",
    electronic: "/assets/live-music-demo.svg",
    folk: "/assets/live-music-demo.svg",
    pop: "/assets/live-music-demo.svg",
    tours: "/assets/theater-ticket-demo.svg",
    "walking-tours": "/assets/theater-ticket-demo.svg",
    "food-tours": "/assets/theater-ticket-demo.svg",
    museums: "/assets/theater-ticket-demo.svg",
    "art-museums": "/assets/theater-ticket-demo.svg",
    "history-museums": "/assets/theater-ticket-demo.svg",
    desserts: "/assets/house-special-demo.svg",
    cake: "/assets/house-special-demo.svg",
    appetizers: "/assets/house-special-demo.svg",
    salads: "/assets/house-special-demo.svg",
  };
  if (map[conceptId]) return map[conceptId];
  if (vertical === "electronics") return "/assets/headphones-demo.svg";
  if (vertical === "experiences") return "/assets/live-music-demo.svg";
  if (vertical === "wine_beverage") return "/assets/wine-red-demo.svg";
  if (vertical === "bodega") return "/assets/chips-demo.svg";
  return "/assets/house-special-demo.svg";
}

function usage() {
  console.log(`
Generate or expand the committed SKU catalog with GPT-6 Luna (one-shot, offline seed).

Usage:
  npm run catalog:generate -- --target 3200 --replace
  npm run catalog:generate -- --add 200 --append

Options:
  --target <n>         Total catalog size including core fixtures (default: ${DEFAULT_TARGET}, used with --replace).
  --add <n>            Number of new SKUs to generate and append (used with --append).
  --replace            Regenerate backend/src/seed/generatedSkus.json from scratch.
  --append             Append new SKUs to backend/src/seed/generatedSkus.json.
  --model <id>         Model ID (default: ${DEFAULT_MODEL}).
  --batch-size <n>     SKUs per LLM request (default: ${DEFAULT_BATCH_SIZE}).
  --concurrency <n>    Parallel LLM requests (default: ${DEFAULT_CONCURRENCY}).
  --dry-run            Show the generation plan without calling the LLM or writing files.
  --help               Show this help.
`);
}

function parseArgs(argv) {
  const args = {
    mode: "replace",
    target: DEFAULT_TARGET,
    add: null,
    concepts: null,
    model: DEFAULT_MODEL,
    batchSize: DEFAULT_BATCH_SIZE,
    concurrency: DEFAULT_CONCURRENCY,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") args.help = true;
    else if (arg === "--replace") args.mode = "replace";
    else if (arg === "--append") args.mode = "append";
    else if (arg === "--dry-run") args.dryRun = true;
    else if (["--target", "--add", "--concepts", "--model", "--batch-size", "--concurrency"].includes(arg)) {
      const val = argv[++i];
      if (!val) throw new Error(`${arg} requires a value.`);
      if (arg === "--target") args.target = Number(val);
      if (arg === "--add") {
        args.add = Number(val);
        args.mode = "append";
      }
      if (arg === "--concepts") {
        args.concepts = val.split(",").map((s) => s.trim()).filter(Boolean);
      }
      if (arg === "--model") args.model = val;
      if (arg === "--batch-size") args.batchSize = Number(val);
      if (arg === "--concurrency") args.concurrency = Number(val);
    } else {
      throw new Error(`Unknown option '${arg}'. Use --help for usage.`);
    }
  }
  return args;
}

function readGenerated() {
  if (!fs.existsSync(GENERATED_PATH)) return [];
  return JSON.parse(fs.readFileSync(GENERATED_PATH, "utf8"));
}

function buildSystemPrompt() {
  return [
    "You generate realistic, grounded merchant SKU records for a retail, hospitality, and live-events catalog.",
    "Return ONLY valid JSON of the form: {\"items\": [ ... ]}.",
    "Every item MUST have: sourceSkuId (short alphanumeric code like 'WINE-402' or 'ENT-812'), name (realistic product/dish/ticket title), description (1 concise factual sentence), conceptId (MUST be one of the provided allowedConcepts), attributes (JSON object with realistic fields such as priceUsd, brand, volumeMl, packaging, packCount, abvPercent, preparation, varietal, vintage, color, condition, powerWatts, theaterCircuit, genres, seatSection, city), and posCategory (short uppercase POS category).",
    "Rules:",
    "1. NEVER use the brand 'Heineken' or mention 'Heineken' anywhere.",
    "2. NEVER invent conceptIds outside allowedConcepts. NEVER use 'malbec'.",
    "3. For non-alcoholic-beer or non-alcoholic-beverage, abvPercent MUST be 0 or omitted.",
    "4. Vary brands, styles, flavors, regions, venues, and prices realistically. No '(Batch 2)' or numbered clones.",
    "5. Keep descriptions factual and distinct so semantic search embeddings separate products cleanly.",
  ].join("\n");
}

async function callLlmBatch({ merchant, vertical, allowedConcepts, count, batchIndex, apiKey, baseUrl, model, timeoutMs }) {
  const userPayload = {
    merchant: {
      merchantId: merchant.merchantId,
      name: merchant.name,
      merchantType: merchant.merchantType,
      city: merchant.city,
      vertical,
    },
    requestedCount: count,
    batchNumber: batchIndex + 1,
    allowedConcepts,
    instructions: `Generate exactly ${count} distinct, realistic SKUs sold by ${merchant.name} in ${merchant.city}. Distribute across allowedConcepts. Make sourceSkuId unique with prefix 'G${batchIndex + 1}-'.`,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: buildSystemPrompt() },
          { role: "user", content: JSON.stringify(userPayload) },
        ],
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    const content = JSON.parse(text)?.choices?.[0]?.message?.content;
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed.items)) {
      throw new Error("LLM response missing items array.");
    }
    return parsed.items;
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeItem(raw, { merchant, vertical, allowedSet, usedIds, model, seq }) {
  if (!raw || typeof raw !== "object") return null;
  const conceptId = typeof raw.conceptId === "string" ? raw.conceptId.trim() : "";
  if (!allowedSet.has(conceptId)) return null;

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (!name || !description) return null;
  if (/heineken/i.test(name) || /heineken/i.test(description)) return null;

  const attrs = raw.attributes && typeof raw.attributes === "object" && !Array.isArray(raw.attributes)
    ? { ...raw.attributes }
    : {};
  if (typeof attrs.brand === "string" && /heineken/i.test(attrs.brand)) {
    delete attrs.brand;
  }
  if (conceptId === "non-alcoholic-beer" || conceptId === "non-alcoholic-beverage") {
    if ("abvPercent" in attrs) attrs.abvPercent = 0;
  }
  if (typeof attrs.priceUsd !== "number" || !Number.isFinite(attrs.priceUsd) || attrs.priceUsd <= 0) {
    attrs.priceUsd = 14.99;
  } else {
    attrs.priceUsd = Number(attrs.priceUsd.toFixed(2));
  }

  let baseCode = typeof raw.sourceSkuId === "string"
    ? raw.sourceSkuId.trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24)
    : "";
  if (!baseCode) baseCode = `SKU-${seq}`;

  let sourceSkuId = baseCode;
  let suffix = 1;
  while (usedIds.has(`sku:${merchant.merchantId}:${sourceSkuId}`)) {
    sourceSkuId = `${baseCode}-${suffix++}`;
  }
  const _id = `sku:${merchant.merchantId}:${sourceSkuId}`;
  usedIds.add(_id);

  return {
    _id,
    merchantId: merchant.merchantId,
    sourceSkuId,
    canonicalProductId: null,
    name,
    description,
    imageLinks: [pickImageForConcept(conceptId, vertical)],
    attributes: attrs,
    sourceMetadata: {
      merchantName: merchant.name,
      merchantType: merchant.merchantType,
      city: merchant.city,
      posCategory: typeof raw.posCategory === "string" && raw.posCategory.trim()
        ? raw.posCategory.trim().toUpperCase().slice(0, 32)
        : vertical.toUpperCase(),
      generatedBy: model,
    },
    conceptIds: [conceptId],
    tagStatus: "accepted",
    taxonomyVersion: TAXONOMY_VERSION,
    updatedAt: "2026-12-08T00:00:00Z",
  };
}

async function runPool(tasks, concurrency) {
  const results = new Array(tasks.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < tasks.length) {
      const idx = nextIdx++;
      results[idx] = await tasks[idx]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }

  const existingGenerated = args.mode === "append" ? readGenerated() : [];
  const neededTotal = args.mode === "append"
    ? (args.add || 200)
    : Math.max(0, args.target - CORE_FIXTURES.length);

  if (neededTotal <= 0) {
    console.log("Nothing to generate.");
    return;
  }

  // Filter merchants to those supporting requested --concepts (if specified)
  const conceptFilter = args.concepts ? new Set(args.concepts) : null;
  const eligible = MERCHANTS.map((merchant) => {
    const vertical = getVerticalKey(merchant.merchantType);
    const allowedConcepts = conceptFilter
      ? VERTICAL_CONCEPTS[vertical].filter((c) => conceptFilter.has(c))
      : VERTICAL_CONCEPTS[vertical];
    return { merchant, vertical, allowedConcepts };
  }).filter((entry) => entry.allowedConcepts.length > 0);

  if (eligible.length === 0) {
    throw new Error("No merchants match the specified --concepts.");
  }

  // Distribute neededTotal evenly across eligible merchants
  const perMerchantCounts = new Map();
  const basePerMerchant = Math.floor(neededTotal / eligible.length);
  let remainder = neededTotal % eligible.length;
  for (const { merchant } of eligible) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder--;
    perMerchantCounts.set(merchant.merchantId, basePerMerchant + extra);
  }

  const jobs = [];
  for (const { merchant, vertical, allowedConcepts } of eligible) {
    const countForMerchant = perMerchantCounts.get(merchant.merchantId) || 0;
    let remaining = countForMerchant;
    let batchIndex = 0;
    while (remaining > 0) {
      const batchCount = Math.min(args.batchSize, remaining);
      jobs.push({ merchant, vertical, allowedConcepts, count: batchCount, batchIndex });
      remaining -= batchCount;
      batchIndex++;
    }
  }

  console.log(
    `${args.dryRun ? "[dry-run] Would generate" : "Generating"} ${neededTotal} SKUs across ${eligible.length} merchants in ${jobs.length} batches (concurrency=${args.concurrency}, model=${args.model}).`,
  );
  if (args.dryRun) return;

  const config = getConfig();
  if (!config.llm.apiKey) {
    throw new Error("LLM API key not configured. Set LLM_API_KEY or AI_GATEWAY_API_KEY in .env.");
  }
  const timeoutMs = Math.max(config.llm.timeoutMs || 15000, 90000);

  const usedIds = new Set([
    ...CORE_FIXTURES.map((s) => s._id),
    ...existingGenerated.map((s) => s._id),
  ]);

  let completedJobs = 0;
  let seq = 1;
  const generated = [];

  const tasks = jobs.map((job) => async () => {
    const allowedSet = new Set(job.allowedConcepts);
    let collected = [];
    for (let attempt = 1; attempt <= 3 && collected.length < job.count; attempt++) {
      const want = job.count - collected.length;
      try {
        const items = await callLlmBatch({
          merchant: job.merchant,
          vertical: job.vertical,
          allowedConcepts: job.allowedConcepts,
          count: want,
          batchIndex: job.batchIndex * 10 + attempt,
          apiKey: config.llm.apiKey,
          baseUrl: config.llm.baseUrl,
          model: args.model,
          timeoutMs,
        });
        for (const raw of items) {
          if (collected.length >= job.count) break;
          const clean = sanitizeItem(raw, {
            merchant: job.merchant,
            vertical: job.vertical,
            allowedSet,
            usedIds,
            model: args.model,
            seq: seq++,
          });
          if (clean) collected.push(clean);
        }
      } catch (err) {
        if (attempt === 3) {
          console.warn(`  [warn] ${job.merchant.merchantId} batch ${job.batchIndex + 1} failed: ${err.message}`);
        }
      }
    }
    completedJobs++;
    if (completedJobs % 10 === 0 || completedJobs === jobs.length) {
      console.log(`  progress: ${completedJobs}/${jobs.length} batches (${generated.length + collected.length} SKUs)`);
    }
    generated.push(...collected);
  });

  await runPool(tasks, args.concurrency);

  const finalGenerated = args.mode === "append" ? [...existingGenerated, ...generated] : generated;
  const fullCatalog = [...CORE_FIXTURES, ...finalGenerated];

  validateOntologyIntegrity({
    nodes: TAXONOMY_NODES,
    edges: TAXONOMY_EDGES,
    skus: fullCatalog,
    merchants: MERCHANTS,
    taxonomyVersion: TAXONOMY_VERSION,
  });

  fs.writeFileSync(GENERATED_PATH, `${JSON.stringify(finalGenerated, null, 2)}\n`);
  console.log(
    `Done! Wrote ${finalGenerated.length} generated SKUs to ${path.relative(process.cwd(), GENERATED_PATH)} (total catalog: ${fullCatalog.length} SKUs, ${TAXONOMY_NODES.length} taxonomy nodes).`,
  );
}

main().catch((err) => {
  console.error(`[catalog:generate] ${err.message}`);
  process.exitCode = 1;
});
