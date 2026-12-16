import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { createDatabaseReadiness } from "../src/db/readiness.js";
import { createAtlasCluster } from "../src/services/atlasCluster.js";

const startRequest = { method: "POST", headers: { "X-Demo-Action": "start-atlas" } };
const keyConfig = { publicKey: "test-public-key", privateKey: "test-private-key", clusterName: "Demo" };
const firstProject = "000000000000000000000001";
const secondProject = "000000000000000000000002";
const paused = { paused: true, stateName: "IDLE" };

async function serve(t, options) {
  const server = createApp(options).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return async (url, opts) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, opts);
    return { status: res.status, body: await res.json(), headers: res.headers };
  };
}

test("liveness stays up, DB-dependent routes return 503, and missing Atlas settings disable start", async (t) => {
  const atlas = createAtlasCluster({ ...keyConfig, privateKey: "" }, () => assert.fail("unexpected Atlas request"));
  const request = await serve(t, { atlas, readiness: { check: async () => false } });
  assert.equal((await request("/api/health")).body.ok, true);
  const database = await request("/api/database");
  assert.equal(database.headers.get("cache-control"), "no-store");
  assert.deepEqual(database.body, { status: "unavailable", canStart: false });
  assert.equal((await request("/api/skus/meta")).body.code, "DATABASE_UNAVAILABLE");
  assert.equal((await request("/api/taxonomy/tree")).status, 503);
  assert.equal((await request("/api/tagging")).status, 503);
  assert.equal((await request("/api/tagging/models")).status, 200);
  assert.equal((await request("/api/database/start", startRequest)).status, 404);
});

test("shows paused, accepts only the fixed start action, deduplicates requests, and reports recovery", async (t) => {
  let ready = false;
  let starts = 0;
  let resolveStart;
  let startEntered;
  const starting = new Promise((resolve) => { resolveStart = resolve; });
  const entered = new Promise((resolve) => { startEntered = resolve; });
  const request = await serve(t, {
    readiness: { check: async () => ready },
    atlas: {
      configured: true,
      inspect: async () => "paused",
      resume: async () => { starts++; startEntered(); await starting; return "starting"; },
    },
  });
  assert.deepEqual((await request("/api/database")).body, { status: "paused", canStart: true });
  assert.equal((await request("/api/database/start", { method: "POST" })).status, 403);
  assert.equal(starts, 0);

  const first = request("/api/database/start", startRequest);
  await entered;
  try {
    assert.deepEqual((await request("/api/database")).body, { status: "starting", canStart: false });
    assert.deepEqual((await request("/api/database/start", startRequest)).body, { status: "starting", canStart: false });
  } finally {
    resolveStart();
  }
  assert.equal((await first).body.status, "starting");
  assert.equal(starts, 1);
  ready = true;
  assert.deepEqual((await request("/api/database")).body, { status: "ready", canStart: false });
  assert.equal((await request("/api/database/start", startRequest)).body.status, "ready");
  assert.equal(starts, 1);
});

test("reports Atlas errors without exposing upstream details and allows retry", async (t) => {
  const privateDetails = "upstream response with test-private-key";
  let starts = 0;
  const request = await serve(t, {
    readiness: { check: async () => false },
    atlas: {
      configured: true,
      inspect: async () => { throw new Error(privateDetails); },
      resume: async () => {
        if (++starts === 1) throw new Error(privateDetails);
        return "starting";
      },
    },
  });
  assert.deepEqual((await request("/api/database")).body, {
    status: "unavailable", canStart: false, atlasStatusUnavailable: true,
  });
  const failed = await request("/api/database/start", startRequest);
  assert.equal(failed.status, 502);
  assert.doesNotMatch(failed.body.error, /test-private-key/);
  assert.equal((await request("/api/database/start", startRequest)).body.status, "starting");
});

test("Atlas discovers a unique project, rechecks pause state, and only then requests resume", async () => {
  const calls = [];
  let clusterState = paused;
  const atlas = createAtlasCluster(keyConfig, async (endpoint, { resume } = {}) => {
    calls.push([endpoint, Boolean(resume)]);
    if (endpoint.startsWith("/groups?")) return { results: [{ id: firstProject }, { id: secondProject }] };
    if (endpoint.includes(firstProject)) throw Object.assign(new Error(), { status: 404 });
    return clusterState;
  });
  assert.equal(await atlas.inspect(), "paused");
  clusterState = { paused: false, stateName: "UPDATING" };
  assert.equal(await atlas.resume(), "transitioning");
  assert.ok(calls.every(([, resume]) => !resume));
  clusterState = paused;
  assert.equal(await atlas.resume(), "starting");
  assert.deepEqual(calls.at(-1), [`/groups/${secondProject}/clusters/Demo`, true]);
});

test("Atlas will not resume an ambiguous target or an unsupported free cluster", async () => {
  const ambiguous = createAtlasCluster(keyConfig, async (endpoint, { resume }) => {
    assert.equal(resume, undefined);
    if (endpoint.startsWith("/groups?")) return { results: [{ id: firstProject }, { id: secondProject }] };
    return paused;
  });
  await assert.rejects(ambiguous.resume(), /MONGODB_ATLAS_PROJECT_ID/);

  const free = createAtlasCluster({ ...keyConfig, projectId: secondProject }, async (endpoint, { resume }) => {
    assert.equal(endpoint, `/groups/${secondProject}/clusters/Demo`);
    assert.equal(resume, undefined);
    return {
      ...paused,
      replicationSpecs: [{ regionConfigs: [{ electableSpecs: { instanceSize: "M0" } }] }],
    };
  });
  assert.equal(await free.resume(), "unavailable");
});

test("Atlas transport sends Digest credentials on stdin and PATCHes only paused=false", async (t) => {
  const bin = await mkdtemp(path.join(tmpdir(), "leafy-atlas-test-"));
  const oldPath = process.env.PATH;
  t.after(async () => {
    process.env.PATH = oldPath;
    await rm(bin, { force: true, recursive: true });
  });
  await writeFile(path.join(bin, "curl"), `#!/usr/bin/env node
const assert = require("node:assert/strict");
const args = process.argv.slice(2);
const config = require("node:fs").readFileSync(0, "utf8");
assert.equal(config.trim(), 'user = "test-public-key:test-private-key"');
assert.doesNotMatch(args.join(" "), /test-public-key|test-private-key/);
assert.ok(args.includes("--digest"));
assert.ok(args.includes("Accept: application/vnd.atlas.2025-03-12+json"));
assert.equal(args.at(-1), "https://cloud.mongodb.com/api/atlas/v2/groups/${secondProject}/clusters/Demo");
if (args.includes("--request")) {
  assert.equal(args[args.indexOf("--request") + 1], "PATCH");
  assert.deepEqual(JSON.parse(args[args.indexOf("--data") + 1]), { paused: false });
  console.log("{}");
} else {
  console.log(JSON.stringify({ paused: true, stateName: "IDLE" }));
}
process.stdout.write("200");
`, { mode: 0o700 });
  process.env.PATH = `${bin}${path.delimiter}${oldPath}`;
  const atlas = createAtlasCluster({ ...keyConfig, projectId: secondProject });
  assert.equal(await atlas.inspect(), "paused");
  assert.equal(await atlas.resume(), "starting");
});

test("readiness retries failed connections and failed initialization, then continues checking live connections", async () => {
  let attempts = 0;
  let seeds = 0;
  let pingWorks = true;
  const readiness = createDatabaseReadiness({
    cacheMs: 0,
    connect: async () => {
      if (++attempts === 1) throw new Error("offline");
      return { db: { command: async () => { if (!pingWorks) throw new Error("offline"); } } };
    },
    initialize: async () => {
      if (++seeds === 1) throw new Error("seed interrupted");
    },
  });
  const first = readiness.check();
  assert.equal(readiness.check(), first);
  assert.equal(await first, false);
  assert.equal(await readiness.check(), false);
  assert.equal(await readiness.check(), true);
  pingWorks = false;
  assert.equal(await readiness.check(), false);
  pingWorks = true;
  assert.equal(await readiness.check(), true);
  assert.equal(seeds, 2);
});
