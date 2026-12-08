import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getConfig } from "../config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.join(__dirname, "..", "catalog", "modelCatalog.json");
const GATEWAY_CACHE_TTL_MS = 5 * 60 * 1000;

let catalogCache = null;
let gatewayCache = null; // { ids: Set<string>, fetchedAt: number }

export const SORT_DESCRIPTION = "Blended cost ASC (input + output $/MTok)";

export function loadCatalog() {
  if (!catalogCache) {
    catalogCache = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  }
  return catalogCache;
}

async function fetchGatewayModelIds() {
  if (gatewayCache && Date.now() - gatewayCache.fetchedAt < GATEWAY_CACHE_TTL_MS) {
    return gatewayCache.ids;
  }
  const cfg = getConfig();
  const res = await fetch(`${cfg.llm.baseUrl}/models`, {
    headers: {
      "x-api-key": cfg.llm.apiKey,
      Authorization: `Bearer ${cfg.llm.apiKey}`,
    },
  });
  if (!res.ok) {
    const err = new Error(`AI gateway /models returned HTTP ${res.status}.`);
    err.status = 502;
    throw err;
  }
  const data = await res.json();
  const ids = new Set((data.data || []).map((m) => m.id));
  gatewayCache = { ids, fetchedAt: Date.now() };
  return ids;
}

export function blendedCost(model) {
  return (model.pricePerMTok?.input ?? 0) + (model.pricePerMTok?.output ?? 0);
}

// A model is live-selectable if it is chat-capable, not an embedding model,
// mapped to a gateway id, and not marked Down in the catalog.
function isSelectableCatalogEntry(m) {
  return (
    Boolean(m.gatewayId) &&
    m.capabilities?.chat === true &&
    m.capabilities?.embedding !== true &&
    m.status !== "Down"
  );
}

export async function isAllowedLiveModel(modelId) {
  const inCatalog = loadCatalog().models.some(
    (m) => m.gatewayId === modelId && isSelectableCatalogEntry(m),
  );
  if (!inCatalog) return false;
  const gatewayIds = await fetchGatewayModelIds();
  return gatewayIds.has(modelId);
}

export async function listLiveModels() {
  const cfg = getConfig();
  if (!cfg.llm.configured) {
    return { configured: false, models: [], defaultModel: null, sortedBy: SORT_DESCRIPTION };
  }

  const gatewayIds = await fetchGatewayModelIds();
  const models = loadCatalog()
    .models.filter((m) => isSelectableCatalogEntry(m) && gatewayIds.has(m.gatewayId))
    .sort((a, b) => blendedCost(a) - blendedCost(b) || a.displayName.localeCompare(b.displayName))
    .map((m) => ({
      id: m.gatewayId,
      displayName: m.displayName,
      lab: m.lab,
      status: m.status,
      contextWindowTokens: m.contextWindowTokens,
      pricePerMTok: m.pricePerMTok,
      blendedPerMTok: Number(blendedCost(m).toFixed(4)),
    }));

  const preferred = cfg.llm.model;
  const defaultModel = models.some((m) => m.id === preferred) ? preferred : (models[0]?.id ?? null);

  return { configured: true, models, defaultModel, sortedBy: SORT_DESCRIPTION };
}
