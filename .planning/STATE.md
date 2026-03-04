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

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Stack: Grafana Alloy v1.13.2 replaces Promtail (EOL 2026-03-02) and eliminates a separate cAdvisor container
- Stack: Use `grafana/grafana` image from v12.4.0 (not deprecated `grafana/grafana-oss`)
- Architecture: Alloy reads Docker socket via `loki.source.docker` — Loki down never blocks container startup
- Labels: Keep Loki labels to `service`, `level`, `env` only — no high-cardinality OPC UA fields
- Datasources: Set explicit stable `uid:` strings in datasource YAML to avoid dashboard breakage after `down -v`

### Pending Todos

None yet.

### Blockers/Concerns

- Dapr sidecar log visibility: Known open Alloy issue (#1014) — verify all sidecar containers appear in Alloy targets immediately after Phase 2 deployment; have relabeling workaround ready
- Init container log gap: `mongo-init`, `kafka-init`, `rule-engine-seed` logs will not appear in Loki (hard architectural limit of `loki.source.docker`) — document in dashboard descriptions

## Session Continuity

Last session: 2026-03-04
Stopped at: Roadmap created, ready to plan Phase 1
Resume file: None
