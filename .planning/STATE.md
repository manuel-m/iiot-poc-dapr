---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: planning
stopped_at: Completed 04-01-PLAN.md
last_updated: "2026-03-06T08:37:41.353Z"
last_activity: 2026-03-04 — Roadmap created
progress:
  total_phases: 4
  completed_phases: 4
  total_plans: 7
  completed_plans: 7
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-03-04)

**Core value:** All service logs searchable in one place with Grafana, so operators can diagnose issues across the distributed pipeline without SSH-ing into individual containers.
**Current focus:** Phase 1 — Structured Logging

## Current Position

Phase: 1 of 4 (Structured Logging)
Plan: 0 of ? in current phase
Status: Ready to plan
Last activity: 2026-03-04 — Roadmap created

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: —
- Total execution time: —

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: —
- Trend: —

*Updated after each plan completion*
| Phase 01-structured-logging P02 | 3min | 2 tasks | 7 files |
| Phase 01-structured-logging P01 | 4min | 2 tasks | 18 files |
| Phase 01-structured-logging P03 | 4 | 2 tasks | 10 files |
| Phase 02-observability-infrastructure P01 | 30min | 3 tasks | 5 files |
| Phase 03-grafana-dashboards P02 | 10min | 1 tasks | 1 files |
| Phase 03-grafana-dashboards P01 | 3min | 2 tasks | 2 files |
| Phase 03-grafana-dashboards P02 | 58min | 2 tasks | 2 files |
| Phase 04-alerting P01 | 15min | 2 tasks | 1 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Stack: Grafana Alloy v1.13.2 replaces Promtail (EOL 2026-03-02) and eliminates a separate cAdvisor container
- Stack: Use `grafana/grafana` image from v12.4.0 (not deprecated `grafana/grafana-oss`)
- Architecture: Alloy reads Docker socket via `loki.source.docker` — Loki down never blocks container startup
- Labels: Keep Loki labels to `service`, `level`, `env` only — no high-cardinality OPC UA fields
- Datasources: Set explicit stable `uid:` strings in datasource YAML to avoid dashboard breakage after `down -v`
- [Phase 01-structured-logging]: Alert triggers logged at info level with severity/ruleId/sensorId/value fields — significant domain events operators need visible by default
- [Phase 01-structured-logging]: Machine start/stop events logged at info level with machineId field — significant control events
- [Phase 01-structured-logging]: Per-sensor-data processing at debug level — 90 readings/sec at info would flood Loki
- [Phase 01-structured-logging]: Per-service logger.js singleton pattern (not shared npm package) chosen for 5-service CommonJS repo
- [Phase 01-structured-logging]: pino formatters.level converts numeric level to string label — required for Loki {level='error'} queries
- [Phase 01-structured-logging]: Per-message sensor events at debug level — info would flood Loki at 90 readings/second
- [Phase 01-structured-logging]: Stats logging interval % 100 (was % 10/% 50) — reduces debug log volume at high throughput
- [Phase 01-structured-logging]: HTTP request middleware uses manual res.on('finish') pattern rather than pino-http to avoid extra dependency
- [Phase 01-structured-logging]: Per-message sensor data logged at debug level to avoid flooding Loki at 90 readings/second
- [Phase 01-structured-logging]: Child loggers per module with component field (routes-alerts, routes-machines, routes-rules, routes-sensors, routes-tags, websocket, mqtt)
- [Phase 02-observability-infrastructure]: Loki volume mount is loki-data:/loki (not /loki/data) to avoid permission denied on mkdir — Loki manages its own subdirectory layout
- [Phase 02-observability-infrastructure]: delete_request_store: filesystem required in Loki compactor block when retention_enabled: true — Loki v3 fails startup without it
- [Phase 03-grafana-dashboards]: Collapsed Grafana rows nest child panels in row.panels[] array; expanded rows use sibling panels at top level — matches Grafana JSON schema for collapsible rows
- [Phase 03-grafana-dashboards]: Restart threshold: container restart stat panel turns red at value >= 1 (any restart triggers red visual)
- [Phase 03-grafana-dashboards]: Dapr sidecars shown individually (not aggregated) on container health dashboard — lets operators spot which sidecar is misbehaving
- [Phase 03-grafana-dashboards]: allValue '.+' for Loki multi-select variables so {label=~'$var'} regex syntax works correctly in LogQL stream selectors
- [Phase 03-grafana-dashboards]: Dashboard JSON schemaVersion 41 for Grafana 12 compatibility with provisioned dashboards
- [Phase 03-grafana-dashboards]: cAdvisor uses image label (not name) for containerd-snapshotter environments — PromQL filter adjusted post-verification
- [Phase 04-alerting]: Error rate threshold 0.05/sec with 5m pending duration; container restart fires immediately (for: 0s); execErrState: Error to avoid false positives

### Pending Todos

None yet.

### Blockers/Concerns

- Dapr sidecar log visibility: Known open Alloy issue (#1014) — verify all sidecar containers appear in Alloy targets immediately after Phase 2 deployment; have relabeling workaround ready
- Init container log gap: `mongo-init`, `kafka-init`, `rule-engine-seed` logs will not appear in Loki (hard architectural limit of `loki.source.docker`) — document in dashboard descriptions

## Session Continuity

Last session: 2026-03-06T08:33:56.760Z
Stopped at: Completed 04-01-PLAN.md
Resume file: None
