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
  - "cAdvisor uses image label (not name) for containerd-snapshotter environments — PromQL filter adjusted post-verification"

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

- **Duration:** ~58 min (including human verification cycle)
- **Started:** 2026-03-05T06:49:19Z
- **Completed:** 2026-03-05T07:47:03Z
- **Tasks:** 2 of 2 (Task 1 auto, Task 2 human-verify — approved)
- **Files modified:** 2 (container-health.json + log-overview.json post-fix)

## Accomplishments

- Container health dashboard JSON created with stable uid `iiot-container-health` (survives docker compose down -v)
- 5 row groups: Summary (expanded), App Services (expanded), Dapr Sidecars (collapsed), Infrastructure (collapsed), Observability (collapsed)
- Summary row: Top 5 CPU stat, Top 5 Memory stat, Restarts (24h) stat — restart panel turns red at value >= 1
- Each category row has CPU gauge, CPU time series, memory gauge, memory time series, restart time series
- 28 total panels across top-level and nested; all datasource refs use `{"type":"prometheus","uid":"prometheus"}`
- Operator visually verified both dashboards — panels show data, group rows expand correctly, 30s auto-refresh confirmed
- Post-verification fixes applied: cAdvisor containerd-snapshotter label discovery and Loki 3.x LogQL compatibility

## Task Commits

1. **Task 1: Create container health dashboard JSON** - `e849239` (feat)
2. **Task 2: Visual verification** - human-approved (checkpoint, no code commit)

**Post-verification orchestrator fixes:**
- `50d68b0` fix(03-02): cAdvisor container discovery for Docker containerd-snapshotter
- `fbe539d` fix(03-01): LogQL Loki 3.x compatibility for log overview dashboard

## Files Created/Modified

- `observability/grafana/provisioning/dashboards/json/container-health.json` — Complete container health dashboard with 5 row groups, 28 panels, uid=iiot-container-health, schemaVersion 41
- `observability/grafana/provisioning/dashboards/json/log-overview.json` — Updated LogQL queries for Loki 3.x compatibility (post-verification fix)

## Decisions Made

- Collapsed rows (Dapr Sidecars, Infrastructure, Observability) nest child panels in `row.panels[]` array — Grafana collapses them correctly on load
- App Services row left expanded (not collapsed) for immediate visibility when dashboard opens
- Summary row left expanded so Top 5 panels are always visible at the top

## Deviations from Plan

### Auto-fixed Issues (applied by orchestrator post-verification)

**1. [Rule 1 - Bug] Fixed cAdvisor container discovery for Docker containerd-snapshotter**
- **Found during:** Post-Task-1 visual verification
- **Issue:** Docker environments using containerd-snapshotter expose container metrics via `image` label rather than `name` — the `name=~"iiot-.*"` PromQL filter returned no data in affected environments
- **Fix:** Updated PromQL queries to use correct label for containerd-snapshotter discovery
- **Files modified:** `observability/grafana/provisioning/dashboards/json/container-health.json`
- **Commit:** `50d68b0`

**2. [Rule 1 - Bug] Fixed LogQL Loki 3.x compatibility for log overview dashboard**
- **Found during:** Post-Task-1 visual verification of log-overview dashboard (plan 03-01)
- **Issue:** Log overview dashboard used LogQL syntax rejected by Loki 3.x parser — queries returned parse errors in Grafana
- **Fix:** Updated LogQL queries to Loki 3.x compatible syntax
- **Files modified:** `observability/grafana/provisioning/dashboards/json/log-overview.json`
- **Commit:** `fbe539d`

---

**Total deviations:** 2 auto-fixed (both Rule 1 - Bug)
**Impact on plan:** Both fixes required for dashboards to display data. No scope creep.

## Issues Encountered

- cAdvisor metric label varies by Docker storage driver: `containerd-snapshotter` uses `image` label instead of `name`. Identified during visual verification and fixed.
- Loki 3.x tightened LogQL parsing — log overview dashboard queries updated for compatibility post-verification.

## User Setup Required

None - dashboard is provisioned automatically via `provider.yaml` when Grafana starts.

## Next Phase Readiness

- Both dashboards fully operational and operator-verified: log-overview (uid=iiot-log-overview) and container-health (uid=iiot-container-health)
- Phase 03 complete — all planned Grafana dashboards delivered and provisioned as code
- Phase 4 (alerting) can reference dashboard uids `iiot-log-overview` and `iiot-container-health` for alert annotation links

---
*Phase: 03-grafana-dashboards*
*Completed: 2026-03-05*
