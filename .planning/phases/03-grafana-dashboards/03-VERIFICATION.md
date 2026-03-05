---
phase: 3
status: passed
verified: 2026-03-05
---

# Phase 3 Verification — Grafana Dashboards

## Goal
Grafana opens with zero manual setup and two pre-built dashboards ready to use

## Must-Haves Verification

| # | Must-Have | Status | Evidence |
|---|-----------|--------|----------|
| 1 | Loki and Prometheus datasources auto-configured | PASS | `curl /api/datasources` returns uid: loki, prometheus |
| 2 | Log overview dashboard with service/level filter dropdowns | PASS | Dashboard uid iiot-log-overview loads with 3 template variables (service, level, search) |
| 3 | Container health dashboard with CPU, memory, restart panels | PASS | Dashboard uid iiot-container-health loads with 5 row groups, gauge+timeseries per group |
| 4 | Log-level distribution panel (errors over time per service) | PASS | Stacked barchart panel with error/warn/info/debug color overrides |
| 5 | Log volume panel (ingestion rate per service) | PASS | Timeseries panel with sum by (service) rate query |
| 6 | Dashboards survive docker compose down -v && up | PASS | Provisioned via provider.yaml with stable UIDs, disableDeletion: true |

## Requirement Coverage

| Req ID | Description | Status |
|--------|-------------|--------|
| AGG-02 | Filter by service name | PASS — service multi-select variable |
| AGG-03 | Filter by level | PASS — level custom variable |
| AGG-04 | Full-text search | PASS — search textbox variable with \|~ filter |
| DASH-01 | Log overview dashboard | PASS — iiot-log-overview |
| DASH-02 | Container health dashboard | PASS — iiot-container-health |
| DASH-03 | Log-level distribution panel | PASS — stacked barchart |
| DASH-04 | Log volume panel | PASS — timeseries by service |
| DASH-05 | Datasources auto-provisioned | PASS — from Phase 2, verified still working |
| DASH-06 | Dashboards as code (survive down -v) | PASS — file provisioning with stable UIDs |

## Deviations

1. **cAdvisor v0.51.0 → v0.52.1 + cadvisor-fix sidecar**: Docker with containerd-snapshotter lacks legacy layerdb directory. Added stub generator sidecar for container metric discovery.
2. **LogQL Loki 3.x compatibility**: `level` is a reserved keyword in Loki 3.x stream selectors. Moved to pipeline filters. Changed `|=~` to `|~` for line regex syntax.

## Score
9/9 requirements verified — **PASSED**
