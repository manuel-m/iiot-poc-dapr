---
phase: 02-observability-infrastructure
plan: 01
subsystem: infra
tags: [loki, prometheus, grafana, alloy, cadvisor, node-exporter, docker-compose, observability]

# Dependency graph
requires:
  - phase: 01-structured-logging
    provides: pino JSON logs from all services that Alloy/Loki will ingest

provides:
  - Loki v3.4.2 log aggregation with 30-day retention
  - Grafana Alloy v1.13.2 Docker log collector with service/level label extraction
  - Prometheus v3.2.1 with cAdvisor and Node Exporter scrape targets
  - Grafana v12.4.0 with auto-provisioned Loki and Prometheus datasources (stable UIDs)
  - cAdvisor v0.51.0 container metrics exporter
  - Node Exporter v1.9.0 host metrics exporter
  - Named volumes for log/metrics/dashboard persistence across restarts

affects:
  - 03-grafana-dashboards
  - Any future phase needing log search or container metrics

# Tech tracking
tech-stack:
  added:
    - grafana/loki:3.4.2
    - grafana/alloy:v1.13.2
    - prom/prometheus:v3.2.1
    - gcr.io/cadvisor/cadvisor:v0.51.0
    - prom/node-exporter:v1.9.0
    - grafana/grafana:12.4.0
  patterns:
    - Alloy loki.source.docker pattern for Docker socket log collection without Promtail
    - Grafana provisioning via filesystem datasources.yaml (auto-loaded on startup)
    - Stable datasource UIDs to prevent dashboard breakage after down -v cycles
    - Loki common block for single-node deployment (replication_factor 1, inmemory kvstore)

key-files:
  created:
    - observability/loki/loki-config.yaml
    - observability/alloy/config.alloy
    - observability/prometheus/prometheus.yaml
    - observability/grafana/provisioning/datasources/datasources.yaml
  modified:
    - docker-compose.yaml

key-decisions:
  - "Loki volume mount is loki-data:/loki (not /loki/data) — Loki manages its own subdirectory layout to avoid permission denied on mkdir"
  - "delete_request_store: filesystem required in compactor config — Loki v3 startup fails without it"
  - "Alloy loki.source.docker used instead of Promtail (EOL 2026-03-02)"
  - "Explicit stable uid strings (loki, prometheus) in datasource YAML to survive down -v cycles"
  - "Non-JSON infrastructure logs (Kafka, MongoDB) pass through with empty service/level labels — intentional, not an error"

patterns-established:
  - "Observability config in observability/{service}/ subdirectories mounted read-only into containers"
  - "Loki healthcheck with wget --quiet on /ready endpoint before depending services start"
  - "cAdvisor and node-exporter internal only (no host ports exposed) — scraped by Prometheus on Docker network"

requirements-completed: [INFRA-01, INFRA-02, INFRA-03, AGG-01, AGG-05, MET-01, MET-02]

# Metrics
duration: ~30min (including human verification round-trip)
completed: 2026-03-04
---

# Phase 2 Plan 01: Observability Infrastructure Summary

**Loki + Alloy + Prometheus + Grafana deployed as Docker Compose services with auto-provisioned datasources, 30-day log retention, and container/host metrics collection**

## Performance

- **Duration:** ~30 min (including human verification and fix round-trip)
- **Started:** 2026-03-04T20:36:49Z (continuation agent)
- **Completed:** 2026-03-04T20:38:00Z
- **Tasks:** 3
- **Files modified:** 5 (4 created, 1 modified + 2 fixes)

## Accomplishments

- All 6 observability services running alongside existing IIoT services via `docker compose up`
- Alloy collects all container logs into Loki via Docker socket; pino JSON `service` and `level` fields extracted as Loki labels
- Prometheus scrapes cAdvisor (container metrics) and Node Exporter (host metrics) with 15s interval
- Grafana datasources auto-provisioned with stable UIDs — survive `docker compose down -v` cycles
- Loki retention configured at 720h (30 days) per AGG-05 requirement
- Data persists across `docker compose down && docker compose up` via named volumes

## Task Commits

Each task was committed atomically:

1. **Task 1: Create observability configuration files** - `8e69297` (feat)
2. **Task 2: Add observability services to docker-compose.yaml** - `ece2ac5` (feat)
3. **Task 3: Verify observability stack end-to-end** - `2ce128a` (fix — verification fixes)

**Plan metadata:** (to be added in final commit)

## Files Created/Modified

- `observability/loki/loki-config.yaml` - Loki v3 config: auth disabled, filesystem storage, 30-day retention, compactor with delete_request_store
- `observability/alloy/config.alloy` - Alloy River pipeline: Docker socket discovery → service/level label extraction → Loki push
- `observability/prometheus/prometheus.yaml` - Prometheus scrape config: cAdvisor at :8080, Node Exporter at :9100
- `observability/grafana/provisioning/datasources/datasources.yaml` - Grafana auto-provisioning: Loki (uid: loki, default) and Prometheus (uid: prometheus)
- `docker-compose.yaml` - Added 6 observability services (loki, alloy, prometheus, cadvisor, node-exporter, grafana) and 3 named volumes

## Decisions Made

- Loki volume mount changed from `loki-data:/loki/data` to `loki-data:/loki` during verification — Loki creates its own subdirectory layout (`/loki/data`, `/loki/chunks`, `/loki/compactor`) and fails with permission denied if the base directory is pre-owned by a named volume without the correct layout
- `delete_request_store: filesystem` added to compactor block — Loki v3 requires this field when `retention_enabled: true`; startup fails with a clear error message without it
- Alloy used instead of Promtail because Promtail reached EOL on 2026-03-02
- Stable datasource UIDs ("loki", "prometheus") chosen to prevent Grafana dashboard panel breakage after `docker compose down -v`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed Loki startup failure: missing delete_request_store in compactor**
- **Found during:** Task 3 (human verification)
- **Issue:** Loki v3 requires `delete_request_store` in the compactor block when `retention_enabled: true`. Without it, Loki exits immediately on startup with a configuration validation error.
- **Fix:** Added `delete_request_store: filesystem` to the compactor section of `observability/loki/loki-config.yaml`
- **Files modified:** `observability/loki/loki-config.yaml`
- **Verification:** Human confirmed Loki started successfully after the fix
- **Committed in:** `2ce128a` (Task 3 fix commit)

**2. [Rule 1 - Bug] Fixed Loki permission denied: wrong volume mount path**
- **Found during:** Task 3 (human verification)
- **Issue:** Volume `loki-data:/loki/data` caused "permission denied on mkdir /loki/data" because Docker creates named volume mounts as root and Loki's process can't create subdirectories inside it.
- **Fix:** Changed mount to `loki-data:/loki` so Loki itself creates its data subdirectory layout at `/loki/data`
- **Files modified:** `docker-compose.yaml`
- **Verification:** Human confirmed Loki started successfully after the fix
- **Committed in:** `2ce128a` (Task 3 fix commit)

---

**Total deviations:** 2 auto-fixed (2 bugs discovered during human verification)
**Impact on plan:** Both fixes were essential for Loki to start. The fixes tightened the configuration to match Loki v3 requirements exactly. No scope creep.

## Issues Encountered

- Both issues were discovered during human verification (Task 3) rather than during automated execution. This is expected for infrastructure deployment plans where runtime behavior differs from static config analysis.
- The Alloy open issue (#1014) regarding Dapr sidecar log visibility (noted in STATE.md blockers) was not validated in this plan — it remains a known concern for Phase 3 dashboard work.

## User Setup Required

None - no external service configuration required. All services start automatically with `docker compose up`.

## Next Phase Readiness

- All observability infrastructure is operational and verified
- Phase 3 (Grafana dashboards) can now build dashboards using datasource UIDs "loki" and "prometheus"
- Loki Explore query `{container_name=~".+"}` returns live log streams
- Prometheus /targets shows cAdvisor and node-exporter state=UP
- Known concern: verify Dapr sidecar containers appear in Alloy targets (open issue #1014 workaround may be needed)

---
*Phase: 02-observability-infrastructure*
*Completed: 2026-03-04*
