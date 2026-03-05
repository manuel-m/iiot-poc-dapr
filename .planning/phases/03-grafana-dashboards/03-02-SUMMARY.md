---
phase: 03-grafana-dashboards
plan: 02
subsystem: infra
tags: [grafana, prometheus, cadvisor, dashboard, container-health]

# Dependency graph
requires:
  - phase: 02-observability-infrastructure
    provides: cAdvisor metrics, Prometheus datasource with uid=prometheus, container_name labels
provides:
  - Container health Grafana dashboard with CPU, memory, and restart panels organized into 4 collapsible row groups
affects: [04-grafana-alerting]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Grafana dashboard JSON with collapsed row nesting (child panels in row.panels array)
    - PromQL topk() for summary stat panels showing top resource consumers
    - PromQL changes() for restart detection from container_start_time_seconds
    - Datasource refs as {"type":"prometheus","uid":"prometheus"} (uid, not name) for down-v survival

key-files:
  created:
    - observability/grafana/provisioning/dashboards/json/container-health.json
  modified: []

key-decisions:
  - "Collapsed rows (Dapr, Infrastructure, Observability) nest child panels in the row panels array; open rows (Summary, App Services) use sibling panels at top level"
  - "Restart threshold: stat panel turns red at value >= 1 (any restart triggers alert visual)"
  - "Dapr sidecars shown individually (not aggregated) to identify which sidecar is misbehaving"

patterns-established:
  - "Collapsed Grafana row: type=row, collapsed=true, child panels in row.panels[] nested array"
  - "Container group filter: name=~\"iiot-(pattern)\" regex per category, Dapr excluded from App Services via name!~\".*-dapr\""
  - "CPU gauge + timeseries combo: gauge for current value, timeseries for trend — same query, different panel types"

requirements-completed: [DASH-02]

# Metrics
duration: 10min
completed: 2026-03-05
---

# Phase 3 Plan 02: Container Health Dashboard Summary

**Grafana container health dashboard with Top-5 summary row and 4 collapsible category groups (App Services, Dapr Sidecars, Infrastructure, Observability) each showing CPU gauge+timeseries, memory gauge+timeseries, and restart timeseries**

## Performance

- **Duration:** ~10 min
- **Started:** 2026-03-05T06:49:19Z
- **Completed:** 2026-03-05T06:59:00Z
- **Tasks:** 1 of 2 (Task 2 is checkpoint:human-verify — awaiting human)
- **Files modified:** 1

## Accomplishments

- Container health dashboard JSON created with stable uid `iiot-container-health` (survives docker compose down -v)
- 5 row groups: Summary (expanded), App Services (expanded), Dapr Sidecars (collapsed), Infrastructure (collapsed), Observability (collapsed)
- Summary row: Top 5 CPU stat, Top 5 Memory stat, Restarts (24h) stat — restart panel turns red at value >= 1
- Each category row has CPU gauge, CPU time series, memory gauge, memory time series, restart time series
- 28 total panels across top-level and nested; all datasource refs use `{"type":"prometheus","uid":"prometheus"}`

## Task Commits

1. **Task 1: Create container health dashboard JSON** - `e849239` (feat)

## Files Created/Modified

- `observability/grafana/provisioning/dashboards/json/container-health.json` — Complete container health dashboard with 5 row groups, 28 panels, uid=iiot-container-health, schemaVersion 41

## Decisions Made

- Collapsed rows (Dapr Sidecars, Infrastructure, Observability) nest child panels in `row.panels[]` array — Grafana collapses them correctly on load
- App Services row left expanded (not collapsed) for immediate visibility when dashboard opens
- Summary row left expanded so Top 5 panels are always visible at the top

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None - dashboard JSON created in single pass, validation passed immediately.

## User Setup Required

None - dashboard is provisioned automatically via `provider.yaml` when Grafana starts.

## Next Phase Readiness

- container-health.json ready to be served by Grafana via the provider.yaml configured in plan 03-01
- Visual verification still pending (Task 2 checkpoint) — operator must confirm panels display data after docker compose up
- Phase 4 (alerting) can reference this dashboard's uid `iiot-container-health` for alert links

---
*Phase: 03-grafana-dashboards*
*Completed: 2026-03-05*
