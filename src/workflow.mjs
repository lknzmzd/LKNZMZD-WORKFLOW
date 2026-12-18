import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initializeDatabase, transaction } from "./database.mjs";

const now = () => new Date().toISOString();
const incidentColumns = "id, asset_id AS assetId, description, severity, status, technician, resolution";

function validText(value) {
  return typeof value === "string" && value.isWellFormed() && !value.includes("\0");
}

function required(value, label, max = 120) {
  if (!validText(value) || !value.trim() || value.trim().length > max) {
    throw new Error("Invalid " + label);
  }
  return value.trim();
}

function writeOne(statement, ...values) {
  if (statement.run(...values).changes !== 1) throw new Error("Expected one database change");
}

// Keep the original in-memory entry point. Both modes use the same commands and schema.
export function createWorkflow(clock = now) {
  return workflow(":memory:", clock);
}

export function openWorkflow(filename, clock = now) {
  if (!validText(filename) || !filename.trim() || filename === ":memory:") {
    throw new Error("Expected a SQLite file path");
  }
  const path = resolve(filename);
  mkdirSync(dirname(path), { recursive: true });
  return workflow(path, clock);
}

function workflow(filename, clock) {
  if (typeof clock !== "function") throw new TypeError("Expected a clock function");
  const db = new DatabaseSync(filename);
  try {
    initializeDatabase(db);
    return operations(db, clock);
  } catch (error) {
    db.close();
    throw error;
  }
}

function operations(db, clock) {
  const hasAsset = db.prepare("SELECT 1 FROM assets WHERE id = ?");
  const getIncident = db.prepare(`SELECT ${incidentColumns} FROM incidents WHERE id = ?`);
  const insertAsset = db.prepare("INSERT INTO assets (id, name, location) VALUES (?, ?, ?)");
  const insertIncident = db.prepare(`
    INSERT INTO incidents (id, asset_id, description, severity, status)
    VALUES (?, ?, ?, ?, 'open')
  `);
  const assign = db.prepare("UPDATE incidents SET status = 'assigned', technician = ? WHERE id = ?");
  const markResolved = db.prepare("UPDATE incidents SET status = 'resolved', resolution = ? WHERE id = ?");
  const append = db.prepare("INSERT INTO events (at, type, actor, data) VALUES (?, ?, ?, ?)");

  const assets = db.prepare("SELECT id, name, location FROM assets ORDER BY position");
  const incidents = db.prepare(`SELECT ${incidentColumns} FROM incidents ORDER BY position`);
  const events = db.prepare("SELECT sequence, at, type, actor, data FROM events ORDER BY sequence");
  const counts = db.prepare(`
    SELECT (SELECT count(*) FROM assets) AS assets,
           count(*) FILTER (WHERE status = 'open') AS open,
           count(*) FILTER (WHERE status = 'assigned') AS assigned,
           count(*) FILTER (WHERE status = 'resolved') AS resolved,
           count(*) FILTER (WHERE severity = 'critical' AND status != 'resolved') AS criticalUnresolved
    FROM incidents
  `);

  function findIncident(id) {
    const current = getIncident.get(required(id, "incident ID"));
    if (!current) throw new Error("Unknown incident");
    return current;
  }

  function change(type, actor, apply) {
    return transaction(db, () => {
      const by = required(actor, "actor");
      const { result, data = result } = apply();
      const at = clock();
      if (!validText(at) || !Number.isFinite(Date.parse(at))) throw new Error("Invalid event time");
      writeOne(append, at, type, by, JSON.stringify(data));
      return result;
    });
  }

  return {
    registerAsset({ id, name, location }, actor) {
      return change("asset.registered", actor, () => {
        id = required(id, "asset ID");
        if (hasAsset.get(id)) throw new Error("Duplicate asset");
        const asset = { id, name: required(name, "name"), location: required(location, "location") };
        writeOne(insertAsset, id, asset.name, asset.location);
        return { result: asset };
      });
    },

    reportIncident({ id, assetId, description, severity }, actor) {
      return change("incident.reported", actor, () => {
        id = required(id, "incident ID");
        if (getIncident.get(id)) throw new Error("Duplicate incident");
        assetId = required(assetId, "asset ID");
        if (!hasAsset.get(assetId)) throw new Error("Unknown asset");
        if (!["low", "medium", "high", "critical"].includes(severity)) {
          throw new Error("Invalid severity");
        }
        description = required(description, "description", 2000);
        writeOne(insertIncident, id, assetId, description, severity);
        return { result: { id, assetId, description, severity, status: "open", technician: null, resolution: null } };
      });
    },

    assignIncident(id, technician, actor) {
      return change("incident.assigned", actor, () => {
        const current = findIncident(id);
        if (current.status !== "open" && current.status !== "assigned") {
          throw new Error("Incident not assignable");
        }
        technician = required(technician, "technician");
        writeOne(assign, technician, current.id);
        return {
          result: { ...current, status: "assigned", technician },
          data: { id: current.id, previousTechnician: current.technician, technician },
        };
      });
    },

    resolveIncident(id, resolution, actor) {
      return change("incident.resolved", actor, () => {
        const current = findIncident(id);
        if (current.status !== "assigned") throw new Error("Incident must be assigned");
        resolution = required(resolution, "resolution", 2000);
        writeOne(markResolved, resolution, current.id);
        return {
          result: { ...current, status: "resolved", resolution },
          data: { id: current.id, resolution },
        };
      });
    },

    snapshot() {
      return transaction(db, () => ({
        assets: assets.all().map(row => ({ ...row })),
        incidents: incidents.all().map(row => ({ ...row })),
        events: events.all().map(row => ({ ...row, data: JSON.parse(row.data) })),
      }), { readOnly: true });
    },

    summary() {
      return { ...counts.get() };
    },

    close() {
      if (db.isOpen) db.close();
    },
  };
}
