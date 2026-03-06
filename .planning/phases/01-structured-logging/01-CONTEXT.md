# Phase 1: Structured Logging - Context

**Gathered:** 2026-03-04
**Status:** Ready for planning

<domain>
## Phase Boundary

Replace all `console.log/error/warn` calls with pino across 5 Node.js services (opcua-server, opcua-gateway, consumer, rule-engine, api) so they emit NDJSON with `level`, `time`, `service`, and `msg` fields. Existing service behavior unchanged — only log output format changes.

</domain>

<decisions>
## Implementation Decisions

### Log level mapping
- Startup messages: info level, condensed to single structured line per service
- Periodic stats (throughput counters): debug level — hidden by default, visible when investigating
- Routine sensor data processing (per-message): debug level
- Significant events (alert triggers, machine start/stop, connection changes): info level
- Errors: error level with structured err object (message, stack, type)
- Warnings (unknown operators, invalid payloads): warn level
- Graceful shutdown (SIGINT/SIGTERM): info level
- Default production log level: info, configurable via LOG_LEVEL env var

### Contextual fields
- Domain fields included as structured JSON properties (not Loki labels): machineId, sensorType, clusterId on sensor-related log lines
- API request logs include structured HTTP context: method, path, statusCode, responseTimeMs
- Component field per module within a service (e.g., service=api + component=websocket, service=opcua-server + component=mqtt-handler)
- Error logs include structured err object via pino's built-in error serializer: { err: { message, stack, type } }

### Logger module setup
- Copy a small logger.js (~15 lines) into each service — no shared npm package
- LOG_LEVEL env var per service (default: info) for runtime verbosity control
- pino-pretty as devDependency, toggled via NODE_ENV or LOG_PRETTY env var for local development readability
- Child loggers for sub-operations: gateway creates child per machine subscription, rule-engine per evaluation context

### Log verbosity
- Startup banners condensed to one structured info line with all details as JSON fields
- Dapr message acknowledgments at debug level
- Shutdown lifecycle events at info level

### Claude's Discretion
- Exact stats logging frequency (currently every 10-30 messages — adjust to reasonable intervals per service)
- pino-pretty toggle mechanism details (env var naming, transport config)
- Whether to add request ID generation for API request correlation

</decisions>

<specifics>
## Specific Ideas

- Loki labels kept to `service`, `level`, `env` only — no high-cardinality fields (decided during project setup, captured in STATE.md)
- Domain context (machineId, sensorType) goes in JSON body for Loki JSON field queries: `{service="rule-engine"} | json | machineId="machine-005"`
- Component field enables module-level filtering without label cardinality explosion

</specifics>

<code_context>
## Existing Code Insights

### Reusable Assets
- No logging library exists — greenfield pino installation across all 5 services
- Each service already has a clear entry point: `src/index.js`

### Established Patterns
- CommonJS throughout (`require`/`module.exports`) — logger.js will use same pattern
- Environment variables with inline defaults: `process.env.X || "default"` — LOG_LEVEL follows this pattern
- Error handling: try-catch with `console.error("Context:", err.message)` — direct replacement target for pino error serializer
- Periodic stats pattern: `if (stats.processed % N === 0)` — keep pattern, change to `logger.debug()`

### Integration Points
- 5 services to modify: opcua-server (4 source files), opcua-gateway (2 files), consumer (1 file), rule-engine (4 files), api (4+ files with routes/)
- ~40+ console.log/error/warn call sites across all services
- Docker Compose: may need LOG_LEVEL env vars added to service definitions
- Package.json: pino added to each service's dependencies, pino-pretty to devDependencies

</code_context>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 01-structured-logging*
*Context gathered: 2026-03-04*
