import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../..");
export const LOCAL_MONGO_DIR = path.join(REPO_ROOT, ".local-mongo");
export const LOCAL_MONGO_URI_FILE = path.join(REPO_ROOT, ".local-mongo.uri");

dotenv.config({ path: path.join(REPO_ROOT, ".env") });

export function getConfig() {
  let uri = process.env.MONGODB_URI?.trim() || "";
  if (!uri && fs.existsSync(LOCAL_MONGO_URI_FILE)) {
    uri = fs.readFileSync(LOCAL_MONGO_URI_FILE, "utf8").trim();
  }
  const llmApiKey = (
    process.env.AI_GATEWAY_API_KEY ||
    process.env.LLM_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ""
  ).trim();
  return {
    mongoUri: uri,
    dbName: (process.env.MONGODB_DB_NAME || "leafy_sku_ontology_mvp").trim(),
    port: Number(process.env.PORT || 3005),
    host: process.env.HOST || "127.0.0.1",
    atlas: {
      publicKey: process.env.MONGODB_ATLAS_PUBLIC_API_KEY?.trim(),
      privateKey: process.env.MONGODB_ATLAS_PRIVATE_API_KEY?.trim(),
      clusterName: process.env.CLUSTER_NAME?.trim(),
      projectId: process.env.MONGODB_ATLAS_PROJECT_ID?.trim(),
    },
    taxonomyVersion: (process.env.TAXONOMY_VERSION || "demo-v1").trim(),
    reviewerIdentity: (process.env.REVIEWER_IDENTITY || "demo-curator").trim(),
    dbTimeLimitMs: Number(process.env.DB_TIME_LIMIT_MS) || 5000,
    llm: {
      apiKey: llmApiKey,
      baseUrl: (
        process.env.LLM_BASE_URL || "https://api.openai.com/v1"
      ).replace(/\/+$/, ""),
      model: (process.env.LLM_MODEL || "gpt-4o-mini").trim(),
      timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 15000),
      configured: Boolean(llmApiKey),
    },
  };
}
