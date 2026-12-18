import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { initializeDatabase, transaction } from "../src/database.mjs";
import { openWorkflow } from "../src/workflow.mjs";

const writer = fileURLToPath(new URL("./fixtures/writer.mjs", import.meta.url));
const instant = "2026-01-02T03:04:05.000Z";
const asset = { id: "A-1", name: "Conveyor", location: "Zone A" };
const incident = { id: "I-1", assetId: asset.id, description: "Sensor fault", severity: "critical" };

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "workflow-"));
  const file = join(dir, "workflow.sqlite");
  const handles = [];
  t.after(() => {
    for (const handle of handles) handle.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir, file,
    open(clock = () => instant) {
      const handle = openWorkflow(file, clock);
      handles.push(handle);
      return handle;
    },
    inspect(callback) {
      const db = new DatabaseSync(file);
      try {
        return callback(db);
      } finally {
        db.close();
      }
    },
  };
}

function report(w) {
  w.registerAsset(asset, "operator");
  w.reportIncident(incident, "operator");
}

test("a fresh file migrates once and the complete lifecycle survives multiple reopens", t => {
  const { open, inspect } = workspace(t);
  const first = open();
  assert.deepEqual(first.summary(), { assets: 0, open: 0, assigned: 0, resolved: 0, criticalUnresolved: 0 });
  report(first);
  first.assignIncident(incident.id, "tech-1", "lead");
  const assigned = first.snapshot();
  first.close();

  const second = open();
  assert.deepEqual(second.snapshot(), assigned);
  assert.deepEqual(second.summary(), { assets: 1, open: 0, assigned: 1, resolved: 0, criticalUnresolved: 1 });
  second.assignIncident(incident.id, "tech-2", "lead");
  second.resolveIncident(incident.id, "Replaced sensor", "tech-2");
  const resolved = second.snapshot();
  second.close();

  const third = open();
  assert.deepEqual(third.snapshot(), resolved);
  assert.deepEqual(third.summary(), { assets: 1, open: 0, assigned: 0, resolved: 1, criticalUnresolved: 0 });
  assert.deepEqual(resolved.events.map(e => e.sequence), [1, 2, 3, 4, 5]);
  assert.deepEqual(resolved.events[3], {
    sequence: 4, at: instant, type: "incident.assigned", actor: "lead",
    data: { id: incident.id, technician: "tech-2", previousTechnician: "tech-1" },
  });
  assert.throws(() => third.registerAsset(asset, "lead"), /Duplicate asset/);
  assert.throws(() => third.reportIncident(incident, "lead"), /Duplicate incident/);
  assert.throws(() => third.assignIncident(incident.id, "tech-3", "lead"), /not assignable/);
  assert.deepEqual(third.snapshot(), resolved);
  inspect(db => {
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 1);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  });
});

test("insertion order, Unicode and literal SQL characters round-trip without aliasing", t => {
  const { open } = workspace(t);
  const w = open();
  const tricky = { id: "Z'01", name: "Линия 🛠️", location: "Köln · 传送带" };
  const description = "Stop'; DROP TABLE assets; --\nCheck sensor.";
  const returned = w.registerAsset(tricky, " operator ");
  returned.name = "changed";
  w.registerAsset(asset, "operator");
  w.reportIncident({ ...incident, assetId: tricky.id, description }, "operator");
  const snapshot = w.snapshot();
  snapshot.events[0].data.id = "changed";
  w.close();
  const recovered = open().snapshot();
  assert.deepEqual(recovered.assets, [tricky, asset]);
  assert.deepEqual(recovered.events[0].data, tricky);
  assert.equal(recovered.events[0].actor, "operator");
  assert.equal(recovered.incidents[0].description, description);
});

test("file mode refuses temporary paths, lossy text and operations after close", t => {
  for (const path of [undefined, "", "  ", ":memory:", "broken\0path"]) {
    assert.throws(() => openWorkflow(path), /file path/);
  }
  const { open } = workspace(t);
  const w = open();
  for (const id of ["A\0B", "A\ud800", "A".repeat(121)]) {
    assert.throws(() => w.registerAsset({ ...asset, id }, "operator"), /Invalid asset ID/);
  }
  assert.deepEqual(w.snapshot(), { assets: [], incidents: [], events: [] });
  w.close();
  w.close();
  assert.throws(() => w.snapshot());
  assert.throws(() => w.summary());
  assert.throws(() => w.registerAsset(asset, "operator"));
});

test("failed event inserts roll back every command, including an ignored insert", t => {
  const { open, inspect } = workspace(t);
  const w = open();
  inspect(db => db.exec(`
    CREATE TRIGGER reject_event AFTER INSERT ON events WHEN NEW.actor = 'fail'
      BEGIN SELECT RAISE(ABORT, 'Injected event failure'); END;
    CREATE TRIGGER skip_event BEFORE INSERT ON events WHEN NEW.actor = 'skip'
      BEGIN SELECT RAISE(IGNORE); END;
  `));
  function rejectThenAccept(command) {
    const before = w.snapshot();
    assert.throws(() => command("fail"), /Injected event failure/);
    assert.deepEqual(w.snapshot(), before);
    assert.throws(() => command("skip"), /Expected one database change/);
    assert.deepEqual(w.snapshot(), before);
    command("ok");
  }
  rejectThenAccept(actor => w.registerAsset(asset, actor));
  rejectThenAccept(actor => w.reportIncident(incident, actor));
  rejectThenAccept(actor => w.assignIncident(incident.id, "tech-1", actor));
  rejectThenAccept(actor => w.assignIncident(incident.id, "tech-2", actor));
  rejectThenAccept(actor => w.resolveIncident(incident.id, "Done", actor));
  w.close();
  const result = open().snapshot();
  assert.deepEqual(result.events.map(e => e.sequence), [1, 2, 3, 4, 5]);
  assert.equal(result.events[3].data.previousTechnician, "tech-1");
  assert.equal(result.incidents[0].resolution, "Done");
});

test("two live connections see only committed incident states and events", t => {
  const { open } = workspace(t);
  const reader = open();
  report(reader);
  const before = reader.snapshot();
  const other = open(() => {
    assert.deepEqual(reader.snapshot(), before);
    return instant;
  });
  other.assignIncident(incident.id, "tech-1", "lead");
  assert.deepEqual(reader.snapshot(), other.snapshot());
  reader.resolveIncident(incident.id, "Done", "tech-1");
  assert.throws(() => other.assignIncident(incident.id, "tech-2", "lead"), /not assignable/);
  assert.deepEqual(reader.snapshot(), other.snapshot());
});

test("an interrupted child process preserves earlier commits and leaves no partial resolution", t => {
  const { open, file } = workspace(t);
  const w = open();
  report(w);
  w.assignIncident(incident.id, "tech-1", "lead");
  const before = w.snapshot();
  w.close();
  const child = spawnSync(process.execPath, [writer, file, "interrupt"], { encoding: "utf8", timeout: 15000 });
  assert.equal(child.status, 73, child.error?.message ?? child.stderr);
  const recovered = open();
  assert.deepEqual(recovered.snapshot(), before);
  recovered.resolveIncident(incident.id, "Done after restart", "tech-1");
  assert.equal(recovered.snapshot().events.at(-1).sequence, 4);
});

test("two writer processes retain every assignment and the correct previous technician", async t => {
  const { open, file } = workspace(t);
  const w = open();
  report(w);
  const run = promisify(execFile);
  const leads = ["team-a", "team-b"];
  const results = await Promise.allSettled(leads.map(team =>
    run(process.execPath, [writer, file, team], { timeout: 20000 })
  ));
  for (const result of results) if (result.status === "rejected") throw result.reason;
  const snapshot = w.snapshot();
  const assignments = snapshot.events.slice(2);
  assert.equal(assignments.length, 20);
  assert.equal(new Set(assignments.map(e => e.data.technician)).size, 20);
  let previous = null;
  for (const [i, event] of assignments.entries()) {
    assert.equal(event.sequence, i + 3);
    assert.equal(event.data.previousTechnician, previous);
    previous = event.data.technician;
  }
  assert.equal(snapshot.incidents[0].technician, previous);
});

test("unrelated and newer databases are refused without changing their bytes", t => {
  const { open, file, inspect } = workspace(t);
  inspect(db => db.exec("CREATE TABLE notes (note TEXT); INSERT INTO notes VALUES ('keep me')"));
  function verifyRefusal(pattern) {
    const original = readFileSync(file);
    assert.throws(() => open(), pattern);
    assert.deepEqual(readFileSync(file), original);
  }
  verifyRefusal(/nonempty or unrelated/);
  inspect(db => db.exec("PRAGMA user_version = 1"));
  verifyRefusal(/Expected a WORKFLOW database/);
  inspect(db => db.exec("PRAGMA application_id = 0x57464c57; PRAGMA user_version = 999"));
  verifyRefusal(/Unsupported WORKFLOW schema version 999/);
});

test("running out of database pages during migration leaves a clean, retryable file", t => {
  const { inspect, open } = workspace(t);
  inspect(db => {
    db.exec("PRAGMA max_page_count = 3");
    assert.throws(() => initializeDatabase(db), /database or disk is full/);
    assert.equal(db.isTransaction, false);
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema").all(), []);
    assert.equal(db.prepare("PRAGMA application_id").get().application_id, 0);
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 0);
    db.exec("PRAGMA max_page_count = 1000");
    initializeDatabase(db);
  });
  report(open());
  assert.equal(open().summary().criticalUnresolved, 1);
});

test("a busy COMMIT rolls back and releases the writer lock", t => {
  const { open, inspect } = workspace(t);
  const w = open();
  report(w);
  const before = w.snapshot();
  inspect(reader => {
    reader.exec("BEGIN; SELECT * FROM incidents");
    inspect(writer => {
      writer.exec("PRAGMA busy_timeout = 1");
      assert.throws(() => transaction(writer, () => {
        writer.exec("UPDATE incidents SET description = 'pending'");
        assert.equal(writer.prepare("SELECT description FROM incidents").get().description, "pending");
      }), /database is locked/);
      assert.equal(writer.isTransaction, false);
    });
    reader.exec("ROLLBACK");
  });
  assert.deepEqual(w.snapshot(), before);
  w.assignIncident(incident.id, "tech-1", "lead");
});

test("SQLite also rejects orphan records, inconsistent status and changes to existing events", t => {
  const { open, inspect } = workspace(t);
  const w = open();
  report(w);
  const before = w.snapshot();
  inspect(db => {
    db.exec("PRAGMA foreign_keys = ON");
    assert.throws(() => db.exec("UPDATE incidents SET asset_id = 'missing'"), /FOREIGN KEY/);
    assert.throws(() => db.exec("UPDATE incidents SET status = 'resolved'"), /CHECK/);
    assert.throws(() => db.exec("UPDATE events SET actor = 'other'"), /append-only/);
    assert.throws(() => db.exec("DELETE FROM events"), /append-only/);
  });
  assert.deepEqual(w.snapshot(), before);
});

test("repeated SQLite demos read the same synthetic records in fresh processes", t => {
  const { dir } = workspace(t);
  const demo = fileURLToPath(new URL("../src/demo.mjs", import.meta.url));
  const run = () => JSON.parse(execFileSync(process.execPath, [demo, "--sqlite"], {
    cwd: dir, encoding: "utf8", timeout: 15000,
  }));
  const first = run();
  assert.equal(first.events.length, 4);
  assert.equal(first.summary.resolved, 1);
  assert.deepEqual(run(), first);
});
