---
phase: 03-grafana-dashboards
plan: "01"
subsystem: infra
tags: [grafana, loki, dashboard, provisioning, logql]

# Dependency graph
requires:
  - phase: 02-observability-infrastructure
    provides: Loki datasource with stable uid "loki", Grafana v12.4.0 with provisioning mount, Docker Compose observability stack
provides:
  - Grafana dashboard provider YAML auto-discovering JSON files from provisioning/dashboards/json/
  - Log overview dashboard (uid iiot-log-overview) with service/level/search variables and 4 panels
affects:
  - 03-02 (container health dashboard uses same provider, same json/ directory)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Grafana dashboard provisioning via JSON files in provisioning/dashboards/json/ with provider.yaml"
    - "Stable datasource uid references in dashboard JSON ('loki', 'prometheus') to survive down -v"
    - "LogQL rate() and count_over_time() for log volume and level distribution panels"
    - "Loki label stream selector {service=~'$service', level=~'$level'} with template variable regex escape (.+)"

key-files:
  created:
    - observability/grafana/provisioning/dashboards/provider.yaml
    - observability/grafana/provisioning/dashboards/json/log-overview.json
  modified: []

key-decisions:
  - "allValue: '.+' used for multi-select 'All' in Loki regex stream selectors — required for {label=~'$var'} syntax"
  - "level custom variable uses '.+' value (not '$__all') so it works with =~ operator in LogQL"
  - "Dashboard schemaVersion 41 used — Grafana 12 compatible"

patterns-established:
  - "Dashboard JSON pattern: all panel datasource fields use object {type, uid} not string name"
  - "All dashboards in IIoT Grafana folder via provider folderUid 'iiot'"
  - "Provider disableDeletion + allowUiUpdates=false ensures provisioned state is source of truth"

requirements-completed: [DASH-05, DASH-06, DASH-01, DASH-03, DASH-04, AGG-02, AGG-03, AGG-04]

# Metrics
duration: 3min
completed: 2026-03-05
---

# Phase 3 Plan 01: Grafana Dashboard Provider and Log Overview Dashboard Summary

**Grafana dashboard provider YAML and log overview dashboard JSON provisioning 4-panel log analysis UI with service, level, and full-text search variables backed by Loki**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-05T06:49:01Z
- **Completed:** 2026-03-05T06:52:01Z
- **Tasks:** 2 (1 file creation, 1 smoke-test)
- **Files modified:** 2

## Accomplishments
- Created provider.yaml enabling Grafana auto-discovery of dashboard JSON files on startup — dashboards survive `docker compose down -v` without reconfiguration
- Created log-overview.json with uid "iiot-log-overview": 4 panels (Log Volume by Service, Error Rate by Service, Log Level Distribution stacked bar, Log Stream) and 3 template variables (service multi-select, level dropdown, search textbox)
- Grafana API smoke-test confirmed: dashboard loads by uid, all 4 panels present, all 3 variables correct, both datasources (loki, prometheus) accessible

## Task Commits

Each task was committed atomically:

1. **Task 1: Create dashboard provider YAML and log overview dashboard JSON** - `4f9d7e6` (feat)
2. **Task 2: Smoke-test dashboards via Grafana API** - no file changes (verification only)

**Plan metadata:** (created after this summary)

## Files Created/Modified
- `observability/grafana/provisioning/dashboards/provider.yaml` - Dashboard file provider pointing Grafana at /etc/grafana/provisioning/dashboards/json
- `observability/grafana/provisioning/dashboards/json/log-overview.json` - Complete log overview dashboard with 4 panels and 3 template variables

## Decisions Made
- Used `allValue: ".+"` for service multi-select variable so `{service=~"$service"}` works correctly with Loki regex stream selectors
- Used `".+"` as the "All" value for the level custom variable (not `$__all`) so `level=~"$level"` works in LogQL
- schemaVersion 41 for Grafana 12 compatibility

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required. Dashboard is auto-provisioned on `docker compose up`.

## Next Phase Readiness
- Dashboard provider infrastructure is in place for Plan 03-02 (container health dashboard) — drop additional JSON files into the same `json/` directory
- Log overview dashboard accessible at http://localhost:3000 in the IIoT folder
- Grafana credentials: admin/admin (default dev config)
- Known limitation: init containers (mongo-init, kafka-init, rule-engine-seed) do not appear in Loki — noted in each panel description

---
*Phase: 03-grafana-dashboards*
*Completed: 2026-03-05*
