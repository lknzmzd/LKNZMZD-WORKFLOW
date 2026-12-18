const APPLICATION_ID = 0x57464c57; // WFLW

// Each entry advances SQLite user_version by one. Append new migrations in order.
const migrations = [
  `
    CREATE TABLE assets (
      position INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE CHECK (length(trim(id)) BETWEEN 1 AND 120),
      name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
      location TEXT NOT NULL CHECK (length(trim(location)) BETWEEN 1 AND 120)
    ) STRICT;

    CREATE TABLE incidents (
      position INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE CHECK (length(trim(id)) BETWEEN 1 AND 120),
      asset_id TEXT NOT NULL REFERENCES assets(id),
      description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 2000),
      severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
      status TEXT NOT NULL CHECK (status IN ('open', 'assigned', 'resolved')),
      technician TEXT CHECK (length(trim(technician)) BETWEEN 1 AND 120),
      resolution TEXT CHECK (length(trim(resolution)) BETWEEN 1 AND 2000),
      CHECK (
        (status = 'open' AND technician IS NULL AND resolution IS NULL) OR
        (status = 'assigned' AND technician IS NOT NULL AND resolution IS NULL) OR
        (status = 'resolved' AND technician IS NOT NULL AND resolution IS NOT NULL)
      )
    ) STRICT;
    CREATE INDEX incidents_by_asset ON incidents(asset_id);

    CREATE TABLE events (
      sequence INTEGER PRIMARY KEY,
      at TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN (
        'asset.registered', 'incident.reported', 'incident.assigned', 'incident.resolved'
      )),
      actor TEXT NOT NULL CHECK (length(trim(actor)) BETWEEN 1 AND 120),
      data TEXT NOT NULL CHECK (json_valid(data) AND json_type(data) = 'object')
    ) STRICT;

    CREATE TRIGGER events_no_update BEFORE UPDATE ON events
      BEGIN SELECT RAISE(ABORT, 'Event history is append-only'); END;
    CREATE TRIGGER events_no_delete BEFORE DELETE ON events
      BEGIN SELECT RAISE(ABORT, 'Event history is append-only'); END;
  `,
];

// Synchronous only. Acquire the write lock before reading any state used by a command.
export function transaction(db, operation, { readOnly = false } = {}) {
  db.exec(readOnly ? "BEGIN" : "BEGIN IMMEDIATE");
  try {
    const result = operation();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    // Some SQLite errors have already rolled back the entire transaction.
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function migrate(db) {
  const { application_id: applicationId } = db.prepare("PRAGMA application_id").get();
  const { user_version: version } = db.prepare("PRAGMA user_version").get();
  if (version < 0 || version > migrations.length) {
    throw new Error(`Unsupported WORKFLOW schema version ${version}`);
  }
  if (version === 0) {
    if (applicationId !== 0 || db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
      throw new Error("Cannot initialize a nonempty or unrelated database");
    }
    db.exec(`PRAGMA application_id = ${APPLICATION_ID}`);
  } else if (applicationId !== APPLICATION_ID) {
    throw new Error("Expected a WORKFLOW database");
  }

  for (let i = version; i < migrations.length; i++) {
    db.exec(migrations[i]);
    db.exec(`PRAGMA user_version = ${i + 1}`);
  }
}

export function initializeDatabase(db) {
  if (typeof db.isTransaction !== "boolean") {
    throw new Error("WORKFLOW requires Node.js 22.16+ on the 22.x line or Node.js 24+");
  }
  db.exec("PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON; PRAGMA synchronous = EXTRA");
  transaction(db, () => migrate(db));
}
