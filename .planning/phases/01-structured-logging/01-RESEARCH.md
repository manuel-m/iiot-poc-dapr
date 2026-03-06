# Phase 1: Structured Logging - Research

**Researched:** 2026-03-04
**Domain:** pino structured logging for Node.js CommonJS microservices
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Log level mapping:**
- Startup messages: info level, condensed to single structured line per service
- Periodic stats (throughput counters): debug level — hidden by default, visible when investigating
- Routine sensor data processing (per-message): debug level
- Significant events (alert triggers, machine start/stop, connection changes): info level
- Errors: error level with structured err object (message, stack, type)
- Warnings (unknown operators, invalid payloads): warn level
- Graceful shutdown (SIGINT/SIGTERM): info level
- Default production log level: info, configurable via LOG_LEVEL env var

**Contextual fields:**
- Domain fields included as structured JSON properties (not Loki labels): machineId, sensorType, clusterId on sensor-related log lines
- API request logs include structured HTTP context: method, path, statusCode, responseTimeMs
- Component field per module within a service (e.g., service=api + component=websocket, service=opcua-server + component=mqtt-handler)
- Error logs include structured err object via pino's built-in error serializer: { err: { message, stack, type } }

**Logger module setup:**
- Copy a small logger.js (~15 lines) into each service — no shared npm package
- LOG_LEVEL env var per service (default: info) for runtime verbosity control
- pino-pretty as devDependency, toggled via NODE_ENV or LOG_PRETTY env var for local development readability
- Child loggers for sub-operations: gateway creates child per machine subscription, rule-engine per evaluation context

**Log verbosity:**
- Startup banners condensed to one structured info line with all details as JSON fields
- Dapr message acknowledgments at debug level
- Shutdown lifecycle events at info level

### Claude's Discretion
- Exact stats logging frequency (currently every 10-30 messages — adjust to reasonable intervals per service)
- pino-pretty toggle mechanism details (env var naming, transport config)
- Whether to add request ID generation for API request correlation

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| LOG-01 | All Node.js backend services emit structured JSON logs via pino to stdout | pino writes NDJSON to stdout by default; `base` option adds service field; all 5 services confirmed as targets |
| LOG-02 | Log entries include level, timestamp, service name, and message fields | pino default fields: `level` (numeric), `time` (epoch ms), `msg`; `formatters.level` converts level to string label; `base.service` adds service; `pino.stdTimeFunctions.isoTime` adds ISO timestamp |
| LOG-03 | Existing console.log calls replaced with pino logger across all services | 110 console.* call sites mapped across 5 services + simulator; each service gets a `src/logger.js` module |
</phase_requirements>

---

## Summary

Phase 1 replaces all `console.log/error/warn` calls across 5 Node.js services (opcua-server, opcua-gateway, consumer, rule-engine, api) with pino structured JSON logging. The codebase is CommonJS throughout. There are approximately 80 console call sites across the 5 in-scope services (the remaining 30 are in `simulator/` and `bridge/`, which are not part of this phase).

The standard approach is: one `logger.js` per service (~15 lines), created with `require('pino')`. Each service's logger sets `level` from `LOG_LEVEL` env var, embeds `service` name in `base`, outputs the level as a string label via `formatters.level`, and uses ISO timestamps. Child loggers are created for sub-modules by passing contextual fields to `logger.child({ component: '...' })`. The `pino-pretty` transport is enabled conditionally when `LOG_PRETTY=true` or `NODE_ENV=development`.

**Primary recommendation:** Use pino v9/v10 (current stable: v10.3.1) with one `logger.js` per service, toggled pino-pretty transport, and child loggers for per-module components. Do not install a shared logging package — copy the 15-line module into each service.

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| pino | ^9.x or ^10.x (current: 10.3.1) | JSON logger to stdout | Fastest Node.js logger; direct stdout write; NDJSON format Loki expects; built-in error serializer; child loggers; CommonJS compatible |
| pino-pretty | ^13.x (latest) | Human-readable dev output | Official pino companion; pino.transport() integration; dev-only devDependency |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| pino-std-serializers | bundled with pino | err serializer | Automatically included — provides `{ type, message, stack }` on `err` key |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| pino | winston | winston is 3-5x slower, pino chosen for this project |
| pino | bunyan | bunyan is unmaintained, pino is the successor pattern |
| per-service logger.js | shared npm package | shared package adds complexity with no benefit for 5 services in same repo |

**Installation (per service, run in each service directory):**
```bash
pnpm add pino
pnpm add -D pino-pretty
```

All 5 services: `consumer/`, `api/`, `rule-engine/`, `opcua-server/`, `opcua-gateway/`

---

## Architecture Patterns

### Recommended Project Structure (per service)

```
{service}/
├── src/
│   ├── logger.js        # new — pino instance, exported singleton
│   ├── index.js         # modified — require('./logger'), replace console calls
│   └── ...              # all other .js files — require('../logger') or require('./logger')
└── package.json         # modified — add pino dep, pino-pretty devDep
```

For `consumer/` (flat structure):
```
consumer/
├── logger.js            # new — at root (same level as index.js)
├── index.js             # modified
└── package.json
```

### Pattern 1: Base Logger Module (logger.js)

**What:** Single exported pino instance with service name, level from env, ISO timestamp, string level labels, and conditional pino-pretty transport.

**When to use:** Copy this pattern into every service. Adjust `service` value only.

```javascript
// Source: pino official docs (getpino.io) + verified via WebFetch 2026-03-04
'use strict';

const pino = require('pino');

const transport = (process.env.LOG_PRETTY === 'true' || process.env.NODE_ENV === 'development')
  ? { target: 'pino-pretty', options: { colorize: true, ignore: 'pid,hostname' } }
  : undefined;

const logger = pino(
  {
    level: process.env.LOG_LEVEL || 'info',
    base: { service: 'consumer' },           // change per service
    formatters: {
      level(label) { return { level: label }; },
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: {
      err: pino.stdSerializers.err,
    },
  },
  transport ? pino.transport(transport) : undefined
);

module.exports = logger;
```

**Output (JSON, production):**
```json
{"level":"info","time":"2026-03-04T09:00:00.000Z","service":"consumer","msg":"Consumer started","port":3001}
```

### Pattern 2: Child Logger for Sub-modules

**What:** `logger.child()` creates a logger that inherits all parent config and appends a `component` field to every log line. Caller does not repeat the field.

**When to use:** Any module that is imported by the main service entry. Pass the child logger in or create it in the module.

```javascript
// Source: pino docs + verified via WebFetch 2026-03-04
// In a sub-module (e.g., ruleLoader.js):
const logger = require('./logger');
const log = logger.child({ component: 'rule-loader' });

log.info({ rulesCount: 5 }, 'Rules loaded');
// Output: {"level":"info","time":"...","service":"rule-engine","component":"rule-loader","rulesCount":5,"msg":"Rules loaded"}
```

Child loggers for gateway per-machine subscriptions:
```javascript
// opcua-gateway/src/index.js
const log = logger.child({ component: 'subscription', machineId: sensor.machineId });
log.debug({ sensorType: sensor.sensorType }, 'Monitoring sensor');
```

### Pattern 3: Error Logging with Structured err Object

**What:** Pass error as first argument to `logger.error(err, 'message')`. The `serializers.err` config serializes it to `{ type, message, stack }` in JSON output.

**When to use:** All catch blocks replacing `console.error('msg:', err.message)`.

```javascript
// Source: pino-std-serializers README + verified via WebFetch 2026-03-04
try {
  await writeToInflux(data);
} catch (err) {
  logger.error({ err }, 'InfluxDB write failed');
  // Output: {"level":"error","time":"...","service":"consumer","err":{"type":"Error","message":"connect ECONNREFUSED","stack":"..."},"msg":"InfluxDB write failed"}
}
```

Note: Pass `err` as a property of an object `{ err }`, not as the first positional argument, to preserve the `err` key name in output. Either form works but `{ err }` is explicit.

### Pattern 4: Startup Banner — Single Structured Line

**What:** Replace multiple `console.log` startup lines with one `logger.info({ ...fields }, 'Service started')`.

**When to use:** All service entry points at server listen callback.

```javascript
// Before (5 console.log lines):
console.log(`Consumer listening on port ${APP_PORT}`);
console.log(`  InfluxDB: ${config.influx.url} (bucket: ${config.influx.bucket})`);
console.log("--- Consumer active, waiting for Dapr pub/sub messages ---");

// After (1 structured line):
logger.info(
  { port: APP_PORT, influxUrl: config.influx.url, bucket: config.influx.bucket },
  'Consumer started'
);
```

### Pattern 5: Periodic Stats at Debug Level

**What:** Keep the `if (stats.processed % N === 0)` gate, change `console.log` to `logger.debug`.

**When to use:** consumer `stats.processed % 10`, opcua-gateway `stats.published % 50`, rule-engine `stats.processed % 30`.

```javascript
if (stats.processed % 50 === 0) {
  logger.debug({ published: stats.published, errors: stats.errors }, 'Gateway stats');
}
```

### Pattern 6: Significant Event Logging at Info

**What:** Alert triggers, machine start/stop, connection state changes logged at info with structured fields.

**When to use:** Alert fired in rule-engine, machine command received in opcua-server, MQTT connect in both.

```javascript
// Alert trigger (rule-engine/src/index.js)
logger.info(
  { severity: alert.severity, ruleId: alert.ruleId, sensorId: alert.sensorId, value: alert.value },
  'Alert triggered'
);

// Machine simulation event (opcua-server/src/addressSpace.js)
logger.info({ machineId }, 'Simulation started');
logger.info({ machineId }, 'Simulation stopped');
```

### Anti-Patterns to Avoid

- **Multiple startup console.log lines:** Consolidate into one `logger.info({ ...fields }, 'Service started')`. Loki ingests each line as a separate log record.
- **Logging per sensor data value at info level:** 90 sensor readings/second at info would flood Loki. Use `debug` for per-reading events.
- **`console.log("RAW BODY:", JSON.stringify(...))` in consumer:** This is a temporary debug line — remove entirely (or convert to `logger.debug` if still needed during development).
- **Template string interpolation in log message:** `logger.info(`Value: ${x}`)` prevents Loki structured field queries. Use `logger.info({ value: x }, 'Sensor reading')` instead.
- **Passing `err.message` string instead of `err` object:** `logger.error('Failed: ' + err.message)` loses stack trace. Always pass `{ err }` to get full error object.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JSON serialization of log lines | Custom JSON.stringify log function | pino | pino uses fast-json-stringify, handles circular references, Buffer overflow edge cases |
| Error stack trace capture | `err.stack.split('\n')` | `serializers: { err: pino.stdSerializers.err }` | Handles Error.cause chaining, non-Error objects, cross-platform stack formats |
| Log level filtering | `if (level >= minLevel)` guard | pino's built-in `level` option | pino skips serialization entirely below threshold — zero cost for filtered levels |
| Dev-mode pretty printing | Custom colorized formatter | `pino-pretty` via `pino.transport()` | pino-pretty runs in a worker thread — no impact on main thread throughput |
| Child context propagation | Manual field merging on every log call | `logger.child({ component: '...' })` | Child logger is zero-copy — fields merged once at creation |

**Key insight:** pino's architecture separates serialization (sync, in-process) from transport (async, worker thread). Never add synchronous formatting in the logger module — it defeats pino's design.

---

## Common Pitfalls

### Pitfall 1: pino.transport() with pino-pretty causes JSON output loss in production
**What goes wrong:** If `LOG_PRETTY=true` is accidentally set in docker-compose, logs become human-readable text that Loki cannot parse as JSON.
**Why it happens:** pino.transport() replaces the default stdout writer with pino-pretty.
**How to avoid:** Default to no transport (raw JSON to stdout). Only enable pino-pretty when `LOG_PRETTY=true` is explicitly set. Never set `LOG_PRETTY` in docker-compose environment blocks.
**Warning signs:** `docker compose logs api` shows colorized text with `INFO` prefix instead of `{...}` JSON lines.

### Pitfall 2: pino-pretty not installed causes startup crash
**What goes wrong:** `pino.transport({ target: 'pino-pretty' })` throws `Cannot find module 'pino-pretty'` if not installed.
**Why it happens:** pino-pretty is a separate package. As a devDependency it is excluded from Docker production builds.
**How to avoid:** The conditional transport guard (`LOG_PRETTY === 'true'`) means Docker containers never invoke the transport. pino-pretty only needs to be installed locally for dev use. Docker images don't need it.
**Warning signs:** Service crashes at startup with `MODULE_NOT_FOUND` for pino-pretty.

### Pitfall 3: Level field outputs a number instead of string
**What goes wrong:** Default pino outputs `"level":30` (info) instead of `"level":"info"`. Loki label `level` won't match string queries like `{level="info"}`.
**Why it happens:** pino uses numeric levels internally for performance.
**How to avoid:** Always include `formatters: { level(label) { return { level: label }; } }` in every logger.js.
**Warning signs:** Grafana label filter `{level="error"}` returns 0 results.

### Pitfall 4: Passing logger between modules via require creates multiple pino instances
**What goes wrong:** Each module calls `require('pino')()` independently — different instances, potential config inconsistency.
**Why it happens:** CommonJS `require()` caches modules, so `require('./logger')` returns the same instance everywhere — but only if all files require the same file path.
**How to avoid:** One `logger.js` per service that exports the singleton. All other files `require('./logger')` or `require('../logger')`. Never instantiate pino in a sub-module.
**Warning signs:** Some log lines missing the `service` field, or different log levels active in different modules.

### Pitfall 5: Dapr sidecar and node-opcua emit their own logs
**What goes wrong:** `docker compose logs consumer` shows a mix of pino JSON lines and Dapr/node-opcua plaintext or JSON from the sidecar container.
**Why it happens:** Each container writes to its own stdout. `docker compose logs consumer` aggregates the application container only; the sidecar is `consumer-dapr`.
**How to avoid:** Understand that Dapr sidecar logs are separate. This is architectural, not a pino problem. Log volume for Loki may be higher than expected.
**Warning signs:** Seeing `{"app_id":"consumer",...}` structured logs that differ from pino format — those are Dapr's own logs.

### Pitfall 6: consumer/index.js has `console.log("RAW BODY:", JSON.stringify(req.body, null, 2))`
**What goes wrong:** This debug line dumps entire Kafka message bodies as pretty-printed JSON embedded inside the outer JSON log line — causes multi-line output that breaks NDJSON parsing.
**Why it happens:** Debug code left in from development.
**How to avoid:** Remove this line entirely. If body inspection is needed: `logger.debug({ body: req.body }, 'Raw Dapr message')` — pino will serialize cleanly.
**Warning signs:** Multi-line output in `docker compose logs consumer`.

---

## Code Examples

Verified patterns from pino official docs and GitHub README (accessed 2026-03-04):

### Complete logger.js Template

```javascript
// Source: pino GitHub README + getpino.io API docs (verified 2026-03-04)
'use strict';

const pino = require('pino');

const isPretty =
  process.env.LOG_PRETTY === 'true' || process.env.NODE_ENV === 'development';

const transport = isPretty
  ? pino.transport({ target: 'pino-pretty', options: { colorize: true, ignore: 'pid,hostname' } })
  : undefined;

const logger = pino(
  {
    level: process.env.LOG_LEVEL || 'info',
    base: { service: 'SERVICE_NAME_HERE' },
    formatters: {
      level(label) { return { level: label }; },
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: {
      err: pino.stdSerializers.err,
    },
  },
  transport
);

module.exports = logger;
```

### Child Logger Creation

```javascript
// Source: pino API docs child() section (verified 2026-03-04)
const logger = require('./logger');
const log = logger.child({ component: 'mqtt-handler' });

log.info({ broker: MQTT_BROKER_URL }, 'MQTT connected');
log.warn({ machineId, command }, 'Unknown command received');
log.error({ err }, 'MQTT connection error');
```

### Error Logging (replacing console.error patterns)

```javascript
// Before: console.error("Processing error:", err.message)
// After:
logger.error({ err }, 'Sensor processing error');

// Before: console.error("Fatal error:", err); process.exit(1)
// After:
logger.fatal({ err }, 'Fatal startup error');
process.exit(1);
```

### API HTTP Request Logging (without pino-http)

```javascript
// Manual request logging middleware for api/src/index.js
// Satisfies: method, path, statusCode, responseTimeMs fields
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    logger.info(
      { method: req.method, path: req.path, statusCode: res.statusCode, responseTimeMs: Date.now() - start },
      'HTTP request'
    );
  });
  next();
});
```

Note: `pino-http` is the official middleware but is NOT required for this phase. The manual pattern above satisfies LOG-02's structured HTTP context requirement and avoids adding another dependency.

### LOG_LEVEL in docker-compose.yaml (example)

```yaml
# Add to each service's environment block in docker-compose.yaml
environment:
  LOG_LEVEL: "info"          # default; override per-service as needed
  # LOG_PRETTY: "true"       # NEVER set in compose — breaks Loki parsing
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `bunyan` logger | `pino` | ~2018 | pino is 5-10x faster, bunyan unmaintained |
| `winston` for structured logs | `pino` | 2019-2021 | pino is significantly faster, simpler API |
| `pino-pretty` via pipe (`node app.js \| pino-pretty`) | `pino.transport({ target: 'pino-pretty' })` | pino v7+ | Transport API runs pino-pretty in worker thread — cleaner DX |
| `pino/file` transport for file logging | stdout + Docker/Loki collection | Docker era | Never write to files in containers — collect from stdout |
| `console.log` in Docker containers | pino JSON to stdout | Current best practice | Docker logging driver reads stdout; Loki/Alloy parse NDJSON |

**Deprecated/outdated:**
- `require('pino-pretty')` passed directly as a stream: replaced by `pino.transport({ target: 'pino-pretty' })` (the old stream approach is still functional but the transport API is preferred)
- Numeric level values in output (e.g. `"level":30`): Loki label extraction requires string labels; always use `formatters.level`

---

## Open Questions

1. **Should the `consumer` debug line `console.log("RAW BODY:", JSON.stringify(...))` be removed or converted?**
   - What we know: It is a debug-only logging line that breaks NDJSON format if left as-is
   - What's unclear: Whether it's still useful for debugging Dapr message envelope structure
   - Recommendation: Remove it — the Dapr message structure is stable and well-understood; if needed, convert to `logger.debug({ body: req.body }, 'Dapr message received')` which pino serializes cleanly

2. **Stats logging interval adjustment (Claude's Discretion)**
   - What we know: Current intervals are `% 10` (consumer), `% 50` (gateway), `% 30` (rule-engine)
   - What's unclear: Optimal interval given 90 sensor readings/second throughput
   - Recommendation: `% 100` for consumer (every ~2s at current rate), `% 100` for gateway, `% 50` for rule-engine — reduces debug log volume at high throughput

3. **Request ID generation for API correlation (Claude's Discretion)**
   - What we know: CONTEXT.md marks this as Claude's discretion
   - What's unclear: Whether the added complexity is worth it for this POC scale
   - Recommendation: Skip request ID generation — the `method + path + statusCode + responseTimeMs` fields are sufficient for diagnosing API issues at this scale without the overhead of UUID generation per request

---

## Validation Architecture

> nyquist_validation is enabled (not explicitly disabled in config.json).

### Test Framework
| Property | Value |
|----------|-------|
| Framework | None configured (CLAUDE.md: "No tests configured") |
| Config file | None — Wave 0 gap |
| Quick run command | `docker compose logs --no-log-prefix --tail=20 api \| grep -c '"level"'` (smoke: count JSON lines) |
| Full suite command | Manual verification: `docker compose logs --no-log-prefix {service} \| node -e "process.stdin.setEncoding('utf8'); let ok=0,bad=0; process.stdin.on('data',d=>d.split('\n').filter(Boolean).forEach(l=>{try{const o=JSON.parse(l);if(o.level&&o.time&&o.service&&o.msg)ok++;else bad++;}catch{bad++;}})); process.stdin.on('end',()=>console.log('ok:'+ok+' bad:'+bad))"` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| LOG-01 | Service emits JSON with `service` field to stdout | smoke | `docker compose logs --no-log-prefix --tail=50 api \| grep -c '"service"'` | ❌ Wave 0 |
| LOG-01 | All 5 services produce parseable NDJSON | smoke | `docker compose logs --no-log-prefix --tail=10 consumer rule-engine opcua-gateway opcua-server api \| node -e "..."` | ❌ Wave 0 |
| LOG-02 | Log lines contain level (string), time (ISO), service, msg | smoke | `docker compose logs --no-log-prefix --tail=5 api \| node -e "const l=JSON.parse(require('fs').readFileSync('/dev/stdin','utf8').trim().split('\n')[0]);console.assert(typeof l.level==='string');console.assert(typeof l.time==='string');console.assert(l.service);console.assert(l.msg)"` | ❌ Wave 0 |
| LOG-03 | No console.log calls remain in any service JS file | lint | `grep -rn "console\." consumer/ api/ rule-engine/ opcua-server/ opcua-gateway/ --include="*.js" \| grep -v node_modules` (zero output = pass) | ✅ (grep, no file needed) |

### Sampling Rate
- **Per task commit:** `grep -rn "console\." {service}/src/ --include="*.js" | grep -v node_modules` (zero output = pass)
- **Per wave merge:** Full `docker compose up -d && docker compose logs --tail=20 api consumer rule-engine` inspection
- **Phase gate:** All 5 services show NDJSON output with `level`, `time`, `service`, `msg` fields before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] No test files needed — validation is grep-based and docker-logs-based
- [ ] Framework install: None required — bash + node one-liners only
- [ ] Pre-flight check script: `scripts/check-no-console.sh` — runs the grep, exits 1 if any console calls found

*(Primary validation is operational: run the stack and inspect logs. No unit test framework required for this phase.)*

---

## Sources

### Primary (HIGH confidence)
- pino GitHub README (github.com/pinojs/pino) — version 10.3.1 current, CommonJS API, child loggers, transport API, formatters.level, stdTimeFunctions.isoTime
- pino API docs (github.com/pinojs/pino/blob/main/docs/api.md) — formatters, base, serializers, stdSerializers.err
- pino-std-serializers README (github.com/pinojs/pino-std-serializers) — err serializer fields: type, message, stack
- pino-pretty GitHub README (github.com/pinojs/pino-pretty) — transport configuration, ignore option, colorize, stdout default

### Secondary (MEDIUM confidence)
- dash0.com/guides/logging-in-node-js-with-pino — microservice logger.js pattern, child loggers, error logging
- betterstack.com/community/guides/logging/how-to-install-setup-and-use-pino-to-log-node-js-applications/ — CommonJS setup, default fields list, conditional transport
- signoz.io/guides/pino-logger/ — level formatter, base options, transport conditional pattern

### Tertiary (LOW confidence)
- None — all critical claims verified against primary sources

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — pino 10.3.1 confirmed current stable; API verified against official GitHub docs
- Architecture: HIGH — CommonJS pattern confirmed; child logger API verified; transport API confirmed
- Pitfalls: HIGH — numeric level output pitfall verified against pino defaults; pino-pretty dependency pitfall is logical from architecture; NDJSON breaking pitfall verified from consumer code inspection
- Validation: MEDIUM — no test framework exists; grep-based and operational validation is practical but manual

**Research date:** 2026-03-04
**Valid until:** 2026-09-04 (pino is stable; API unlikely to change in 6 months)
