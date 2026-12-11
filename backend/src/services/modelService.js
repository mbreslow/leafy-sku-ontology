import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getConfig } from "../config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.join(__dirname, "..", "catalog", "modelCatalog.json");

let catalogCache = null;

export const SORT_DESCRIPTION = "Blended cost ASC (input + output $/MTok)";

export function loadCatalog() {
  if (!catalogCache) {
    catalogCache = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  }
  return catalogCache;
}

export function blendedCost(model) {
  return (model.pricePerMTok?.input ?? 0) + (model.pricePerMTok?.output ?? 0);
}

// A model is live-selectable if it is chat-capable, not an embedding model,
// has a model id, and is not marked Down in the local catalog cache.
function isSelectableCatalogEntry(m) {
  return (
    Boolean(m.gatewayId) &&
    m.capabilities?.chat === true &&
    m.capabilities?.embedding !== true &&
    m.status !== "Down"
  );
}

export async function isAllowedLiveModel(modelId) {
  if (!modelId || typeof modelId !== "string") return false;
  const cfg = getConfig();
  if (modelId === cfg.llm.model) return true;
  return loadCatalog().models.some(
    (m) => m.gatewayId === modelId && isSelectableCatalogEntry(m),
  );
}

export async function listLiveModels() {
  const cfg = getConfig();
  const preferred = cfg.llm.model;

  const models = loadCatalog()
    .models.filter((m) => isSelectableCatalogEntry(m))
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

  if (preferred && !models.some((m) => m.id === preferred)) {
    models.unshift({
      id: preferred,
      displayName: preferred,
      lab: "Configured Default",
      status: "Healthy",
      contextWindowTokens: null,
      pricePerMTok: null,
      blendedPerMTok: null,
    });
  }

  const defaultModel = preferred || (models[0]?.id ?? null);

  return {
    configured: cfg.llm.configured,
    models,
    defaultModel,
    sortedBy: SORT_DESCRIPTION,
  };
}
