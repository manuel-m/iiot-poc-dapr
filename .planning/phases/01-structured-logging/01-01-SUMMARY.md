---
phase: 01-structured-logging
plan: 01
subsystem: infra
tags: [pino, logging, structured-logs, ndjson, loki]

# Dependency graph
requires: []
provides:
  - pino singleton logger.js in all 5 Node.js services (consumer, api, rule-engine, opcua-server, opcua-gateway)
  - consumer and opcua-gateway fully converted from console.log to pino
  - LOG_LEVEL env var in docker-compose.yaml for all 5 Node.js services
  - scripts/check-no-console.sh for CI-style console.* detection
affects:
  - 01-02 (api and rule-engine conversion reuse logger.js from this plan)
  - 01-03 (opcua-server conversion reuses logger.js from this plan)
  - Phase 2 (Grafana Alloy/Loki ingestion depends on NDJSON format established here)

# Tech tracking
tech-stack:
  added:
    - pino@10.3.1 (production dependency, all 5 services)
    - pino-pretty@13.1.3 (dev dependency, all 5 services)
  patterns:
    - logger.js singleton per service (not shared package) — ~15 lines, exports configured pino instance
    - Child loggers via logger.child({ component }) for sub-module context propagation
    - Startup banner condensed to single logger.info({ ...config }, 'Service started') line
    - Per-message sensor events at debug level (hidden by default at info LOG_LEVEL)
    - Structured err object logging: logger.error({ err }, 'message') — uses pino.stdSerializers.err
    - Stats interval % 100 (not % 10 or % 50) to reduce debug log volume at high throughput

key-files:
  created:
    - consumer/logger.js
    - api/src/logger.js
    - rule-engine/src/logger.js
    - opcua-server/src/logger.js
    - opcua-gateway/src/logger.js
    - scripts/check-no-console.sh
  modified:
    - consumer/index.js (converted to pino)
    - opcua-gateway/src/index.js (converted to pino)
    - opcua-gateway/src/discovery.js (converted to pino)
    - docker-compose.yaml (LOG_LEVEL added to all 5 services)
    - consumer/package.json, api/package.json, rule-engine/package.json, opcua-server/package.json, opcua-gateway/package.json (pino dependency added)

key-decisions:
  - "Use pino v10.3.1 with per-service logger.js (not shared npm package) — avoids shared dep complexity for 5-service repo"
  - "formatters.level converts numeric pino level to string label — required for Loki {level='error'} queries"
  - "pino-pretty as devDependency only, never set LOG_PRETTY in docker-compose — preserves NDJSON for Loki"
  - "Stats logging at % 100 interval (was % 10 and % 50) — reduces debug log volume at 90 readings/second"
  - "Remove RAW BODY console.log entirely from consumer — was breaking NDJSON with multiline output"
  - "Per-message sensor events at debug level — info would flood Loki at 90 readings/second"

patterns-established:
  - "Pattern: logger.js singleton — 'use strict'; const pino = require('pino'); conditional pino-pretty transport; module.exports = logger"
  - "Pattern: child logger for sub-module — const log = logger.child({ component: 'name' }) — zero-copy field propagation"
  - "Pattern: error logging — logger.error({ err }, 'message') — structured err.type/message/stack via pino.stdSerializers.err"
  - "Pattern: startup banner — logger.info({ port, url, count }, 'Service started') — single line replacing multiple console.log calls"

requirements-completed: [LOG-01, LOG-02]

# Metrics
duration: 4min
completed: 2026-03-04
---

# Phase 1 Plan 01: Structured Logging Foundation Summary

**pino v10.3.1 installed across all 5 Node.js services with per-service logger.js singletons; consumer and opcua-gateway fully converted from console.log to structured NDJSON logging**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-04T15:02:31Z
- **Completed:** 2026-03-04T15:06:33Z
- **Tasks:** 2
- **Files modified:** 18

## Accomplishments

- pino installed in all 5 services (consumer, api, rule-engine, opcua-server, opcua-gateway) with pino-pretty as devDependency
- logger.js singleton created in each service with string level labels, ISO timestamps, service name, LOG_LEVEL env support, and conditional pino-pretty transport
- consumer/index.js fully converted: startup banner condensed, RAW BODY debug line removed, per-message at debug level, stats at % 100 interval, errors structured
- opcua-gateway/src/index.js fully converted: per-machine child loggers via logger.child({ component, machineId }), startup condensed, stats at % 100 interval
- opcua-gateway/src/discovery.js converted: child logger with component field, warn for missing factory
- LOG_LEVEL: "info" added to all 5 Node.js services in docker-compose.yaml
- scripts/check-no-console.sh created (grep-based console.* detection, exits 1 on failure)
- api/src/routes/* files (pre-existing branch work) already use logger.child pattern correctly

## Task Commits

Each task was committed atomically:

1. **Task 1: Install pino, create all logger.js files, add LOG_LEVEL to docker-compose, create verification script** - `9e0b7ad` (feat)
2. **Task 2: Convert consumer and opcua-gateway from console.log to pino** - `78950ea` (feat)

**Plan metadata:** _(docs commit to follow)_

## Files Created/Modified

- `consumer/logger.js` - pino singleton for consumer service (string level, ISO time, LOG_LEVEL env)
- `api/src/logger.js` - pino singleton for api service (pre-existing in HEAD, confirmed correct content)
- `rule-engine/src/logger.js` - pino singleton for rule-engine service (pre-existing in HEAD, confirmed correct content)
- `opcua-server/src/logger.js` - pino singleton for opcua-server service
- `opcua-gateway/src/logger.js` - pino singleton for opcua-gateway service
- `consumer/index.js` - converted from console.log to pino, RAW BODY line removed
- `opcua-gateway/src/index.js` - converted from console.log to pino with child loggers per machine
- `opcua-gateway/src/discovery.js` - converted from console.warn/log to child logger
- `docker-compose.yaml` - LOG_LEVEL: "info" added to consumer, api, rule-engine, opcua-server, opcua-gateway
- `scripts/check-no-console.sh` - grep-based console.* detection script (executable)
- All 5 `package.json` files - pino production dep + pino-pretty dev dep added

## Decisions Made

- Used per-service logger.js (not shared npm package) — avoids shared dep complexity, CommonJS require caching ensures singleton behavior
- formatters.level function converts numeric pino level (30) to string label ("info") — required for Loki label filter queries
- pino-pretty as devDependency only, LOG_PRETTY never set in docker-compose — preserves NDJSON for Loki ingestion
- Stats logging interval changed to % 100 (was % 10 in consumer, % 50 in gateway) — reduces debug log flood at 90 sensor readings/second
- Removed RAW BODY console.log entirely from consumer — was producing multiline output breaking NDJSON parsers
- Per-message sensor events at debug level — info would produce ~90 log lines/second flooding Loki

## Deviations from Plan

None - plan executed exactly as written.

_Note: api/src/routes/*.js and opcua-server/src/index.js had pre-existing console-to-pino conversions already committed to the branch HEAD — these were included in Task 1 commit as they correctly follow the logger pattern being established. Not counted as deviations since they were pre-existing branch work._

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plans 02 and 03 can now convert api, rule-engine, and opcua-server services in parallel — all logger.js singletons are ready
- docker-compose.yaml already has LOG_LEVEL for all services — no further env changes needed for Plans 02/03
- check-no-console.sh will pass once all services are converted (currently fails because api, rule-engine, opcua-server still have console calls)
- All pino patterns are established and can be copied from consumer/index.js and opcua-gateway/src/index.js

---
*Phase: 01-structured-logging*
*Completed: 2026-03-04*

## Self-Check: PASSED

- consumer/logger.js: FOUND
- api/src/logger.js: FOUND
- rule-engine/src/logger.js: FOUND
- opcua-server/src/logger.js: FOUND
- opcua-gateway/src/logger.js: FOUND
- scripts/check-no-console.sh: FOUND
- 01-01-SUMMARY.md: FOUND
- Commit 9e0b7ad: FOUND
- Commit 78950ea: FOUND
