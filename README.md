# LKNZMZD WORKFLOW

Industrial operations and maintenance management for small factories and warehouses.

**Status: v0.1.0 — local, in-memory domain prototype.** Not production-ready.

## Run locally

Requires Node.js 22 or later. No third-party packages.

```sh
npm test
npm run demo
```

The synthetic demo registers equipment, reports an incident, assigns a technician and resolves the incident. It prints a summary and event history.

## Product scope

Equipment inventory, incident reports, preventive maintenance, shift handovers, QR asset identification, technician assignments and operational analytics.

Implemented: asset registration, severity classification, incident state transitions, reassignment, resolution notes, defensive snapshots, event history and status counts.

Limitations: no persistent storage, UI, authentication, company isolation or verified identity. Event actors are supplied labels, not authenticated users. Events are in-memory and not tamper-evident.

See [roadmap](docs/ROADMAP.md).

The product is independently developed using synthetic examples; do not upload employer records, credentials, proprietary code or customer data. No direct machinery control, safety interlocks or autonomous maintenance decisions. Software must not substitute for workplace safety procedures.
