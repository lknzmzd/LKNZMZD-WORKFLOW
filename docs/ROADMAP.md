# Roadmap

## Implemented

- **v0.1.0** introduced asset registration, incident tracking and an in-memory demo.
- **v0.2.0** added local SQLite files, versioned migrations, transactional event history and restart tests.

## Next milestone

**v0.3.0** will add an authenticated API with company and site boundaries. Derive event actors from authenticated identities, enforce role permissions on every operation and test that one company cannot read or modify another company's records. Define how to assign existing local records to a site before enabling shared access.

## Later milestones

- **v0.4.0** Responsive dashboard, equipment register and incident workflow
- **v0.5.0** Maintenance work orders and preventive maintenance
- **v0.6.0** Shift handover and technician workload
- **v0.7.0** QR asset labels, downtime tracking, reporting and exports
- **v0.8.0** Deployment hardening, backups, restore exercises and pilot readiness

These targets may change as pilot requirements emerge.
