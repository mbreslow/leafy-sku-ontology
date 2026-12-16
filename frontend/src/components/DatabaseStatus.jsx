import React, { useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";

const MESSAGES = {
  checking: ["Checking the demo database…", "The catalog will open when MongoDB is ready."],
  unreachable: ["Could not check the demo database", "The demo server did not respond. Retrying automatically."],
  unavailable: ["Demo database unavailable", "The demo will reconnect automatically when MongoDB is reachable."],
  paused: ["Atlas cluster is paused", "Start the cluster to use the catalog, ontology, and tag review."],
  starting: ["Starting the Atlas cluster…", "This can take a few minutes. The demo will reconnect automatically."],
  transitioning: ["Atlas is updating the cluster", "The demo will reconnect automatically when MongoDB is reachable."],
};

export function useDatabaseStatus() {
  const [database, setDatabase] = useState({ status: "checking" });
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const action = useRef({ pending: false, generation: 0 });

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function poll() {
      const { generation, pending } = action.current;
      try {
        if (pending) return;
        const status = await api.getDatabaseStatus(controller.signal);
        if (!controller.signal.aborted && generation === action.current.generation) {
          setDatabase(status);
          if (status.status !== "paused") setStartError("");
        }
      } catch {
        if (!controller.signal.aborted && generation === action.current.generation) {
          setDatabase({ status: "unreachable" });
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
      }
    }
    poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  async function startCluster() {
    if (action.current.pending) return;
    action.current.pending = true;
    action.current.generation++;
    setStarting(true);
    setStartError("");
    try {
      setDatabase(await api.startAtlasCluster());
    } catch (error) {
      setStartError(error.message);
    } finally {
      action.current.pending = false;
      setStarting(false);
    }
  }

  return { database, starting, startError, startCluster };
}

export function DatabaseStatus({ database, starting, startError, startCluster }) {
  const [title, detail] = MESSAGES[database.status] || MESSAGES.unavailable;
  return (
    <section className="database-status" aria-label="Database availability">
      <div role="status">
        <h2>{title}</h2>
        <p>{detail}</p>
        {database.atlasStatusUnavailable && <p>Atlas cluster status could not be verified.</p>}
      </div>
      {database.canStart && (
        <button type="button" className="btn btn-primary" onClick={startCluster} disabled={starting}>
          {starting ? "Requesting start…" : "Start Atlas cluster"}
        </button>
      )}
      {startError && <p role="alert" className="database-start-error">{startError}</p>}
    </section>
  );
}
