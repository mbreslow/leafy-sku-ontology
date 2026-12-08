import fs from "node:fs";
import net from "node:net";
import { MongoClient } from "mongodb";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { getConfig, LOCAL_MONGO_DIR, LOCAL_MONGO_URI_FILE } from "../config.js";

let clientInstance = null;
let dbInstance = null;
let memoryReplSet = null;

function isPortListening(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.setTimeout(400);
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", () => {
      resolve(false);
    });
  });
}

async function resolveConnectionUri({ allowMemoryFallback = true } = {}) {
  const cfg = getConfig();
  if (cfg.mongoUri) {
    // Verify if URI came from .local-mongo.uri and is actually reachable
    if (!process.env.MONGODB_URI && fs.existsSync(LOCAL_MONGO_URI_FILE)) {
      const m = cfg.mongoUri.match(/127\.0\.0\.1:(\d+)/);
      if (m) {
        const up = await isPortListening(Number(m[1]));
        if (up) return { uri: cfg.mongoUri, source: "local-daemon" };
      }
    } else {
      return { uri: cfg.mongoUri, source: "env" };
    }
  }

  if (!allowMemoryFallback) {
    throw new Error("No MONGODB_URI configured and no local MongoDB daemon is running.");
  }

  memoryReplSet = await MongoMemoryReplSet.create({
    replSet: {
      name: "leafydemo",
      count: 1,
      storageEngine: "wiredTiger",
    },
  });
  return { uri: memoryReplSet.getUri(), source: "embedded-memory-replset" };
}

export async function connectDb(options = {}) {
  if (dbInstance) return { db: dbInstance, client: clientInstance };
  const cfg = getConfig();
  const { uri, source } = await resolveConnectionUri(options);
  clientInstance = new MongoClient(uri, {
    // Single shared pool sized for an interactive Express demo API server talking to Atlas over TLS/X.509
    maxPoolSize: 20,
    minPoolSize: 2,
    maxIdleTimeMS: 120000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 30000,
    serverSelectionTimeoutMS: 8000,
  });
  await clientInstance.connect();
  dbInstance = clientInstance.db(options.dbName || cfg.dbName);
  return { db: dbInstance, client: clientInstance, source };
}

export function getDb() {
  if (!dbInstance) {
    throw new Error("Database not initialized. Call connectDb() first.");
  }
  return dbInstance;
}

export function getClient() {
  if (!clientInstance) {
    throw new Error("MongoClient not initialized. Call connectDb() first.");
  }
  return clientInstance;
}

export async function closeDb() {
  if (clientInstance) {
    await clientInstance.close();
    clientInstance = null;
    dbInstance = null;
  }
  if (memoryReplSet) {
    await memoryReplSet.stop();
    memoryReplSet = null;
  }
}

export async function startPersistentLocalDaemon() {
  fs.mkdirSync(LOCAL_MONGO_DIR, { recursive: true });
  memoryReplSet = await MongoMemoryReplSet.create({
    replSet: {
      name: "leafydemo",
      count: 1,
      storageEngine: "wiredTiger",
    },
  });
  const uri = memoryReplSet.getUri();
  fs.writeFileSync(LOCAL_MONGO_URI_FILE, uri, "utf8");
  return { uri, memoryReplSet };
}

export function stopLocalDaemonCleanup() {
  if (fs.existsSync(LOCAL_MONGO_URI_FILE)) {
    fs.unlinkSync(LOCAL_MONGO_URI_FILE);
  }
}

export function sanitizeInspector(payload) {
  return JSON.parse(
    JSON.stringify(payload, (key, value) => {
      if (
        typeof value === "string" &&
        (/password|secret|token|apiKey|authorization|uri|cert|tlsCertificate|connectionString/i.test(
          key,
        ) ||
          /mongodb(\+srv)?:\/\//i.test(value) ||
          /tlsCertificateKeyFile/i.test(value) ||
          /\.pem(\b|$)/i.test(value))
      ) {
        return "[REDACTED]";
      }
      return value;
    }),
  );
}
