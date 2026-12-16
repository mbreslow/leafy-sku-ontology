import { execFile } from "node:child_process";

const API_ROOT = "https://cloud.mongodb.com/api/atlas/v2";
const API_VERSION = "application/vnd.atlas.2025-03-12+json";
const PROJECT_ID = /^[a-f0-9]{24}$/;

function atlasError(status) {
  // Never include upstream response bodies, request details, or credentials.
  return Object.assign(new Error("Atlas Administration API request failed"), { status });
}

function createRequest({ publicKey, privateKey }) {
  return (path, { signal, resume = false } = {}) => new Promise((resolve, reject) => {
    const args = [
      "--disable", "--config", "-", "--silent", "--show-error", "--digest",
      "--proto", "=https", "--max-time", "8",
      "--header", `Accept: ${API_VERSION}`, "--write-out", "\n%{http_code}",
    ];
    if (resume) args.push("--request", "PATCH", "--header", "Content-Type: application/json", "--data", '{"paused":false}');
    const child = execFile("curl", [...args, `${API_ROOT}${path}`], { signal, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      if (err) return reject(atlasError());
      const lastLine = stdout.lastIndexOf("\n");
      const status = Number(stdout.slice(lastLine + 1));
      if (status < 200 || status >= 300 || !status) return reject(atlasError(status));
      if (resume) return resolve();
      try {
        resolve(JSON.parse(stdout.slice(0, lastLine)));
      } catch {
        reject(atlasError(status));
      }
    });
    // Curl reads the credentials through stdin, not through its process arguments.
    child.stdin.on("error", () => {});
    child.stdin.end(`user = ${JSON.stringify(`${publicKey}:${privateKey}`)}\n`);
  });
}

export function createAtlasCluster(config, request = createRequest(config)) {
  const { publicKey, privateKey, clusterName, projectId } = config;
  const configured = Boolean(
    publicKey && privateKey && /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(clusterName ?? "") &&
    (!projectId || PROJECT_ID.test(projectId)),
  );
  const clusterPath = (id) => `/groups/${id}/clusters/${encodeURIComponent(clusterName)}`;
  let discoveredProject;

  async function resolveCluster(signal) {
    if (projectId) return { id: projectId, cluster: await request(clusterPath(projectId), { signal }) };
    if (discoveredProject) {
      try {
        return { id: discoveredProject, cluster: await request(clusterPath(discoveredProject), { signal }) };
      } catch (error) {
        if (error.status !== 404) throw error;
        discoveredProject = undefined;
      }
    }

    // Atlas names are project-scoped. Do not select the first hit when two projects have the same name.
    let match;
    const pageSize = 100;
    for (let pageNum = 1; ; pageNum++) {
      const { results, totalCount } = await request(`/groups?itemsPerPage=${pageSize}&pageNum=${pageNum}`, { signal });
      for (const { id } of results) {
        if (!PROJECT_ID.test(id)) throw atlasError();
        let cluster;
        try {
          cluster = await request(clusterPath(id), { signal });
        } catch (error) {
          if (error.status === 404) continue;
          throw error;
        }
        if (match) throw new Error("Cluster name is ambiguous; configure MONGODB_ATLAS_PROJECT_ID.");
        match = { id, cluster };
      }
      if (results.length < pageSize || pageNum * pageSize >= totalCount) break;
    }
    if (!match) throw atlasError(404);
    discoveredProject = match.id;
    return match;
  }

  function stateOf(cluster) {
    if (cluster.stateName === "UPDATING" || cluster.stateName === "CREATING") return "transitioning";
    if (cluster.paused !== true || cluster.stateName !== "IDLE") return "unavailable";
    const tier = cluster.replicationSpecs?.[0]?.regionConfigs?.[0]?.electableSpecs?.instanceSize;
    return ["M0", "M2", "M5", "FLEX"].includes(tier) ? "unavailable" : "paused";
  }

  return {
    configured,
    async inspect() {
      const { cluster } = await resolveCluster(AbortSignal.timeout(12000));
      return stateOf(cluster);
    },
    async resume() {
      const signal = AbortSignal.timeout(12000);
      const { id, cluster } = await resolveCluster(signal);
      const status = stateOf(cluster);
      if (status !== "paused") return status;
      await request(clusterPath(id), { signal, resume: true });
      return "starting";
    },
  };
}
