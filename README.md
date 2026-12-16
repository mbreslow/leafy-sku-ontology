# leafy SKU Ontology Demo MVP

Runnable MongoDB + Express + React/Vite/D3 proof-of-concept demonstrating how merchant SKU records and a curated single-parent product ontology with lateral relationships live together in **one MongoDB database**, with explainable `$graphLookup` queries and a human-reviewed AI/replay tagging workflow.

## Architecture & Stack

- **Database**: Official `mongodb` Node.js driver (`6.x`) with a single pooled `MongoClient` singleton (`maxPoolSize: 20`, `minPoolSize: 2`) targeting one MongoDB database (`leafy_sku_ontology_mvp` by default; falls back to an offline `MongoMemoryReplSet` if `MONGODB_URI` is unset).
- **Backend**: Express API (`backend/src/`) owning retrieval, bounded `0–6` hop `$graphLookup` traversal, strict schema/output validation, and multi-document transactional review persistence.
- **Frontend**: React 18 + Vite + D3 v7 (`frontend/src/`) styled with a dark MongoDB slate + Spring Green palette (`Outfit` + `JetBrains Mono`) across three pages: **Catalog**, **Ontology**, and **Tag Review**, plus an explainable **Query Inspector** drawer.

## Data Model & Index Design

Four collections in one database (`taxonomyVersion: "demo-v1"`):

1. **`merchant_skus`** (320 authored SKUs across 16 merchants)
   - Embeds 1:1 per-SKU `attributes` (brand, volume, packaging, preparation, theaterCircuit, genres, condition, connectorTypes) and `sourceMetadata` (`merchantType`, `posCategory`, `shelfPlacement`) so merchant facts are never conflated with taxonomy categories.
   - References `canonicalProductId` (nullable) and accepted direct `conceptIds` (`maxItems: 20`) instead of embedding taxonomy trees.
   - Indexes:
     - `{ merchantId: 1, sourceSkuId: 1 }` (`unique: true`) — merchant-scoped lookup.
     - `{ taxonomyVersion: 1, canonicalProductId: 1, _id: 1 }` (partial filter on string `canonicalProductId`) — canonical grouping + deterministic `_id` sort without indexing nulls.
     - `{ taxonomyVersion: 1, conceptIds: 1, _id: 1 }` — category expansion `$in` queries.
     - `{ taxonomyVersion: 1, tagStatus: 1, _id: 1 }` & `{ taxonomyVersion: 1, _id: 1 }` — Tag Review queue & default pagination.
     - Atlas Search `sku_search` (name, description, sourceSkuId, attributes.brand) — keyword search with typo tolerance and prefix matching.
     - Atlas Vector Search `sku_vector_search` (autoEmbed on description, `voyage-4`; facet fields as prefilters) — semantic search.
     - Facet counts use one `$facet` aggregation with per-facet exclusion, so selected facets don't hide their sibling values.
     - Atlas-only: the local MongoMemoryReplSet fallback skips search indexes. `npm run indexes` waits until they are `READY`; changes to an existing index definition must be applied with `updateSearchIndex`, since index creation is skipped when the name already exists.
2. **`taxonomy_nodes`** (55 concepts, max depth 6 edges, bounded `<= 100`)
   - Breadcrumbs and depth are computed dynamically from `taxonomy_edges`.
3. **`taxonomy_edges`** (54 edges: `parent-child` and symmetric `related-to` stored once with `sourceID < targetID`)
   - Non-redundant ESR / covered traversal indexes:
     - `{ taxonomyVersion: 1, relationshipType: 1, sourceID: 1, targetID: 1 }` (`unique: true`) — serves uniqueness + forward `$graphLookup`.
     - `{ taxonomyVersion: 1, relationshipType: 1, targetID: 1, sourceID: 1 }` — serves reverse `$graphLookup` (ancestors) + bidirectional `related-to` lookups.
4. **`tagging_reviews`**
   - Isolated from `merchant_skus` so unaccepted suggestions and queued missing-concept proposals never affect catalog queries.
   - Indexes: `{ taxonomyVersion: 1, createdAt: -1 }` and `{ skuId: 1, status: 1, createdAt: -1 }`.

Strict `$jsonSchema` collection validators (`validationLevel: "strict"`, `validationAction: "error"`) pair with seed/API cross-document checks (node existence, version match, single parent, cycle detection, max depth 6, sorted lateral endpoints).

## Setup & Commands

```bash
# 1. Install root, backend, and frontend dependencies
npm install && npm run install:all

# 2. Configure process-local env (or .env, never committed)
cp .env.example .env
# Set MONGODB_URI and MONGODB_DB_NAME=leafy_sku_ontology_mvp (or leave MONGODB_URI blank for local MongoMemoryReplSet)

# 3. Ensure indexes/validators and seed clean state
npm run indexes
npm run reset

# Generate committed catalog once with GPT-6 Luna (requires LLM_API_KEY)
npm run catalog:generate -- --target 3200 --replace

# 4. Run full automated suite (seed validators, all 6 walkthrough steps, explain checks)
npm test

# 5. Run warm deterministic read benchmark
npm run bench

# 6. Build frontend and run app
npm run build
npm run dev:app
```

- When `MONGODB_URI` is unset, `npm run dev` starts a local `MongoMemoryReplSet` alongside the Express API (`:3005`) and Vite dev server (`:5175`).
- When `MONGODB_URI` is set in env (e.g. Atlas X.509), use `npm run dev:app` (or `npm run build && npm run dev:backend` to serve on `http://127.0.0.1:3005`).

## Atlas availability and optional resume

The demo loads even when MongoDB is unreachable. `/api/health` checks that the server is running, while `/api/database` checks database readiness. The UI polls for recovery and reloads the catalog, ontology, and review data when MongoDB is reachable again. It does not interpret connection failures as evidence that the cluster is paused.

To offer **Start Atlas cluster**, set `MONGODB_ATLAS_PUBLIC_API_KEY`, `MONGODB_ATLAS_PRIVATE_API_KEY`, and `CLUSTER_NAME` for the backend. The key needs [Project Cluster Manager access](https://www.mongodb.com/docs/atlas/pause-terminate-cluster/) for the dedicated cluster named by `CLUSTER_NAME` that backs `MONGODB_URI`. The app shows the button only when the Atlas Administration API confirms the cluster is paused. If the name is not unique across projects the key can access, set `MONGODB_ATLAS_PROJECT_ID` to select the project explicitly. The backend needs `curl` on its `PATH` and network access to `cloud.mongodb.com:443`. If Atlas enforces an API access list, allow the backend's egress IP.

The start action uses the demo's existing access boundary: anyone who can access the demo can request a resume when enabled. Leave the keys unset on deployments where viewers should not have that capability.

## 6-Step Walkthrough

Use the **Walkthrough** bar at the top of the UI to jump directly to each step:

1. **Merchant SKU (`m01:8842`)** — Returns `HEINEKEN BTL` with preserved metadata and image; lookup by `sourceSkuId=1001` demonstrates merchant scoping across `m01` vs `m06`.
2. **Canonical Heineken Bottle** — `product:heineken-original-330ml-bottle` returns the exact 3 mapped merchant records while excluding Heineken draft and Heineken 0.0.
3. **Alcohol Expansion** — Toggling `Include descendants` contrasts direct-only (`Alcohol`) vs 6-hop `$graphLookup` subtree (bottle, draft, Merlot, Cabernet Sauvignon) while excluding Heineken 0.0 (`non-alcoholic-beer`).
4. **Salmon & Lateral Tuna** — Inspects `Salmon`'s ancestor chain (`Food -> Entrée -> Seafood -> Fatty fish -> Salmon`), direct child `Atlantic salmon`, and dashed `↔ related-to` peer `Tuna` (excluded from category expansion).
5. **Mac & Cheese Review** — Suggests `mac-and-cheese` in Replay mode with cited input evidence; authoritative SKU tags remain empty until transactional `Accept` + `Save Review Decision`.
6. **Malbec Gap & House Special Abstention** — Live mode without a server key surfaces `LLM_NOT_CONFIGURED` with explicit Replay switch (no silent fallback); Malbec suggests `Red wine` and queues `Malbec` in the non-publishing Missing-Concept Queue; House Special abstains cleanly.

## Known MVP Limitations

- Synthetic merchants/SKUs and curated `demo-v1` ontology (`<= 100` concepts); single-parent hierarchy only.
- No automated cross-merchant entity resolution, vector/hybrid search cluster, or taxonomy-publishing workflow for queued missing concepts.
- Seed/reset/index commands are local CLI scripts rather than exposed HTTP endpoints; no authentication/multi-tenancy layer for public hosting.

## One-shot catalog generation

`npm run catalog:generate` is the only command that calls the LLM (`gpt-6-luna` by default). It writes validated SKUs to `backend/src/seed/generatedSkus.json`, which is committed and loaded by `npm run seed` / `npm run reset` completely offline.

```bash
# Preview the batch plan without calling the LLM
npm run catalog:generate -- --target 3200 --replace --dry-run

# Regenerate the full committed catalog (~3,200 SKUs across 40 merchants)
npm run catalog:generate -- --target 3200 --replace

# Append 200 additional SKUs later
npm run catalog:generate -- --add 200 --append
```

Every generated SKU is validated against `taxonomy_nodes` and `validateOntologyIntegrity` before writing, and core walkthrough fixtures are never overwritten.
