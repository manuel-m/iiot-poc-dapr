---
phase: 01-structured-logging
plan: 02
subsystem: infra
tags: [pino, structured-logging, nodejs, rule-engine, opcua-server]

# Dependency graph
requires:
  - phase: 01-structured-logging/01-01
    provides: pino installed in all services, logger.js singletons created for rule-engine and opcua-server

provides:
  - rule-engine/src/logger.js — pino singleton (service='rule-engine')
  - rule-engine/src/index.js — structured logging with alert trigger events at info, per-message at debug
  - rule-engine/src/evaluator.js — child logger (component=evaluator), warn on unknown operators
  - rule-engine/src/ruleLoader.js — child logger (component=rule-loader), rules loaded at info
  - rule-engine/src/seed.js — child logger (component=seed), seed events at info
  - opcua-server/src/addressSpace.js — child logger (component=address-space), simulation start/stop at info with machineId
  - opcua-server/src/mqttCommandHandler.js — child logger (component=mqtt-handler), machine commands at info, unknown commands at warn
affects:
  - 01-03 (api conversion will complete the phase)
  - phase-02 (Loki/Alloy ingestion pipeline reads these structured logs)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - pino child logger per sub-module using component field
    - alert trigger events logged at info with severity/ruleId/sensorId/value structured fields
    - machine simulation events logged at info with machineId field
    - periodic stats at debug level every 50 messages
    - error objects passed as { err } for pino serializer to produce type/message/stack

key-files:
  created:
    - rule-engine/src/logger.js
  modified:
    - rule-engine/src/index.js
    - rule-engine/src/evaluator.js
    - rule-engine/src/ruleLoader.js
    - rule-engine/src/seed.js
    - opcua-server/src/addressSpace.js
    - opcua-server/src/mqttCommandHandler.js

key-decisions:
  - "Alert triggers logged at info level with severity, ruleId, sensorId, value fields per user decision in CONTEXT.md"
  - "Machine start/stop events logged at info level with machineId field per user decision in CONTEXT.md"
  - "Per-sensor-data processing logged at debug level to avoid flooding Loki at 90 readings/sec"
  - "Stats logged every 50 messages (% 50) per research recommendation"
  - "sensorSimulation.js not modified — no console calls present, no changes needed"
  - "seed.js enhanced with existingCount check before seeding for idempotency"

patterns-established:
  - "Pattern: child logger per sub-module — const log = require('./logger').child({ component: 'name' })"
  - "Pattern: alert trigger info — logger.info({ severity, ruleId, sensorId, value }, 'Alert triggered')"
  - "Pattern: machine event info — log.info({ machineId }, 'Simulation started/stopped')"
  - "Pattern: command handling info — log.info({ machineId, command }, 'Machine command received')"
  - "Pattern: warn on unknown inputs — log.warn({ field, context }, 'Unknown X received')"

requirements-completed:
  - LOG-03

# Metrics
duration: 3min
completed: 2026-03-04
---

# Phase 1 Plan 02: rule-engine and opcua-server Structured Logging Summary

**Converted rule-engine (4 files) and opcua-server (3 active files) from console.log to pino structured logging with child loggers for sub-modules, alert triggers at info with domain fields, machine events at info with machineId**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-04T15:02:47Z
- **Completed:** 2026-03-04T15:05:55Z
- **Tasks:** 2
- **Files modified:** 7 (1 created, 6 modified)

## Accomplishments
- rule-engine fully converted: index.js, evaluator.js, ruleLoader.js, seed.js — zero console.* calls
- opcua-server converted: addressSpace.js and mqttCommandHandler.js — zero console.* calls
- Child loggers established for 5 sub-modules: evaluator, rule-loader, seed, address-space, mqtt-handler
- Alert trigger events now carry severity, ruleId, sensorId, value as structured JSON fields
- Machine simulation start/stop events carry machineId field for operator queries

## Task Commits

Each task was committed atomically:

1. **Task 1: Convert rule-engine (4 files) to pino structured logging** - `3ddaf0b` (feat)
2. **Task 2: Convert opcua-server (4 files) to pino structured logging** - `d3bbc73` (feat)

## Files Created/Modified
- `rule-engine/src/logger.js` - pino singleton with service='rule-engine' (created)
- `rule-engine/src/index.js` - startup at info, alert triggers at info with domain fields, per-message at debug
- `rule-engine/src/evaluator.js` - child logger component=evaluator, warn on unknown operators with operator/ruleId fields
- `rule-engine/src/ruleLoader.js` - child logger component=rule-loader, rules loaded/reloaded at info with rulesCount
- `rule-engine/src/seed.js` - child logger component=seed, seeded/skipped at info, error at error level
- `opcua-server/src/addressSpace.js` - child logger component=address-space, simulation start/stop at info with machineId
- `opcua-server/src/mqttCommandHandler.js` - child logger component=mqtt-handler, MQTT connected at info, commands at info with machineId/command, unknown at warn

## Decisions Made
- Alert triggers logged at info level (not debug) per user decision: these are significant domain events operators need visible by default
- Machine start/stop logged at info level (not debug) per user decision: significant control events
- Per-sensor-data processing at debug level: 90 readings/sec at info would flood Loki
- Stats every 50 messages (research recommendation from RESEARCH.md Pattern 5)
- seed.js enhanced with idempotency check (existingCount > 0 skips seed) to make it safer for repeated runs
- sensorSimulation.js has zero console calls — no modification needed

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] rule-engine/src/logger.js missing — created as part of Task 1**
- **Found during:** Task 1 (Convert rule-engine to pino structured logging)
- **Issue:** Plan 01 depends_on was not yet executed. logger.js did not exist in rule-engine/src/. opcua-server/src/logger.js also did not exist.
- **Fix:** Created rule-engine/src/logger.js following the exact Pattern 1 from RESEARCH.md. opcua-server/src/logger.js already existed (from previous partial Plan 01 execution).
- **Files modified:** rule-engine/src/logger.js (created)
- **Verification:** All 4 rule-engine files pass `grep -rn "require.*logger"` check showing singleton import
- **Committed in:** 3ddaf0b (Task 1 commit)

**2. [Rule 1 - Bug] seed.js lacked idempotency check**
- **Found during:** Task 1 (seed.js conversion)
- **Issue:** Original seed.js used `$setOnInsert` which handles duplicate prevention per-rule, but there was no check before the loop to skip seeding entirely when rules already exist. The log message "Seeded: rule-temp-high" would appear every restart even when no changes were made.
- **Fix:** Added `existingCount` check at the top — if rules already exist, log info and return early without running the upsert loop
- **Files modified:** rule-engine/src/seed.js
- **Verification:** Logic verified — existingCount > 0 short-circuits correctly
- **Committed in:** 3ddaf0b (Task 1 commit)

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug)
**Impact on plan:** Both fixes essential for correctness. No scope creep.

## Issues Encountered
- Plan 01 dependencies (logger.js files) were partially present — opcua-server/src/logger.js already existed, rule-engine/src/logger.js did not. Created the missing one as Rule 3 auto-fix.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- rule-engine and opcua-server fully converted to pino structured logging
- Plan 03 (api conversion) can proceed independently
- After Plan 03 completes, all 5 services will have zero console.* calls
- Phase 2 (Loki/Alloy ingestion) can then consume structured NDJSON from all services

---
*Phase: 01-structured-logging*
*Completed: 2026-03-04*
