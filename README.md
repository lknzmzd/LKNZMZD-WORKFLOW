# LKNZMZD WORKFLOW

**v0.2.0 · Local operations prototype**

Register equipment, report faults, assign or reassign a technician and record a resolution. The SQLite option keeps those records and their event history across restarts.

## Try it locally

Use Node.js 24 or Node.js 22.16+ on the 22.x line. The project uses the built-in `node:sqlite` module and has no third-party packages.

```sh
npm test
npm run demo
npm run demo:sqlite
```

The first demo runs in memory. The SQLite demo creates `data/demo.sqlite` and seeds an empty database with one synthetic incident. It closes the file, reopens it and verifies that the summary, records and four events match. Repeat the command to read the same records without adding duplicates. Reserve this file for the demo.

## Use a persistent workspace

Run this example once from the repository root in an ES module. Choose a separate file for each local workspace.

```js
import { openWorkflow } from "./src/workflow.mjs";

const work = openWorkflow("data/training.sqlite");
try {
  work.registerAsset({ id: "A-10", name: "Sorter", location: "Zone B" }, "operator");
  work.reportIncident({
    id: "I-10", assetId: "A-10", description: "Sensor fault", severity: "high",
  }, "operator");
  work.assignIncident("I-10", "tech-1", "lead");
  work.resolveIncident("I-10", "Replaced sensor and verified readings", "tech-1");
  console.log(work.summary());
} finally {
  work.close();
}
```

Reopen the same path and call `snapshot()` to retrieve assets, incidents and ordered events. Reusing an asset or incident ID throws an error. For disposable tests, `createWorkflow()` still provides an independent in-memory workspace. Both entry points accept an optional clock function as the last argument.

## Storage behavior

- Each command commits the changed record and its event together. A failed command leaves both unchanged. A series of commands has one commit per command.
- Each write obtains the SQLite write lock before reading current state. Lock contention can block the calling thread for up to three seconds per lock attempt. Use a local disk for this synchronous prototype.
- The first open creates missing parent directories and applies schema version 1 inside a transaction. Later opens check the application ID and schema version. The initializer rejects unrelated populated databases and unsupported versions. v0.1.0 stored records only in memory, so there is no previous database file to import.
- `summary()` counts assets, open, assigned, resolved and unresolved critical incidents. `snapshot()` reads all three tables in one transaction. Event sequence determines order even when timestamps match.
- The tests cover recovery after process interruption, competing writers, failed event inserts, a full database during migration and a blocked commit.

## Limits

This release has no authentication, company or site isolation, browser dashboard or hosted service. Actor names are caller-supplied labels. Database triggers reject direct updates and deletes on the event table, but anyone with file access can alter the database. Keep files private and use synthetic data. Never commit employer or customer records, credentials or runtime databases.

WORKFLOW does not control equipment or replace workplace safety procedures. See the [roadmap](docs/ROADMAP.md) for the next milestone.
