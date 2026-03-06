# Roadmap: IIoT Supervision & Observability

## Overview

This roadmap adds a production-quality observability layer to the existing IIoT Docker Compose pipeline. Phases follow architectural dependencies: structured logging must come first (Loki label extraction requires JSON fields), then the storage and collection infrastructure, then the Grafana visualization layer that depends on running storage, and finally alerting on top of the validated stack.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Structured Logging** - Replace console.log with pino across all Node.js services (completed 2026-03-04)
- [x] **Phase 2: Observability Infrastructure** - Deploy Loki, Prometheus, and Alloy in Docker Compose (completed 2026-03-04)
- [x] **Phase 3: Grafana Dashboards** - Provision Grafana with datasources and pre-built dashboards (completed 2026-03-05)
- [x] **Phase 4: Alerting** - Add error-rate and container-restart alerts in Grafana (completed 2026-03-06)

## Phase Details

### Phase 1: Structured Logging
**Goal**: All Node.js services emit structured JSON logs that Loki can parse by label
**Depends on**: Nothing (first phase)
**Requirements**: LOG-01, LOG-02, LOG-03
**Success Criteria** (what must be TRUE):
  1. Running `docker compose logs api` shows NDJSON lines with `level`, `time`, `service`, and `msg` fields
  2. Running `docker compose logs opcua-gateway consumer rule-engine` shows the same JSON structure in each service
  3. No console.log call remains in any Node.js service; all log output routes through pino
  4. Existing service behavior is unchanged — HTTP responses, Kafka messages, and database writes function identically after the logging change
**Plans:** 3/3 plans complete

Plans:
- [ ] 01-01-PLAN.md — Install pino across all services, create logger.js singletons, convert consumer + opcua-gateway
- [ ] 01-02-PLAN.md — Convert rule-engine + opcua-server to pino with child loggers
- [ ] 01-03-PLAN.md — Convert api service (routes, WebSocket, MQTT, HTTP middleware)

### Phase 2: Observability Infrastructure
**Goal**: All container logs flow to Loki and container metrics flow to Prometheus, with Alloy as the single collection agent
**Depends on**: Phase 1
**Requirements**: INFRA-01, INFRA-02, INFRA-03, AGG-01, AGG-05, MET-01, MET-02
**Success Criteria** (what must be TRUE):
  1. `docker compose up` brings up Loki, Prometheus, Alloy, and Node Exporter alongside existing services with no manual steps
  2. Alloy UI at `http://localhost:12345` shows all application and infrastructure containers as discovered targets (including Dapr sidecar containers)
  3. Querying `{container_name=~".+"}` in Loki returns log streams from all running containers
  4. Prometheus at `http://localhost:9090/targets` shows cAdvisor and Node Exporter in state=UP
  5. Log and metric data persists across `docker compose down && docker compose up` (named volumes intact)
**Plans:** 1/1 plans complete

Plans:
- [ ] 02-01-PLAN.md — Deploy Loki, Alloy, Prometheus, cAdvisor, Node Exporter, and Grafana with config files and docker-compose integration

### Phase 3: Grafana Dashboards
**Goal**: Grafana opens with zero manual setup and two pre-built dashboards ready to use
**Depends on**: Phase 2
**Requirements**: AGG-02, AGG-03, AGG-04, DASH-01, DASH-02, DASH-03, DASH-04, DASH-05, DASH-06
**Success Criteria** (what must be TRUE):
  1. Opening `http://localhost:3000` after `docker compose up` shows Loki and Prometheus datasources already configured — no manual datasource setup required
  2. The log overview dashboard lets an operator filter logs by service name and by level (error/warn/info) using dropdown controls
  3. The container health dashboard shows CPU usage, memory usage, and restart count panels for every container
  4. Log-level distribution panel shows errors over time per service; log volume panel shows ingestion rate per service
  5. All dashboards and datasources survive `docker compose down -v && docker compose up` with no panels showing "Data source not found"
**Plans**: TBD

### Phase 4: Alerting
**Goal**: Grafana fires alerts when services generate excessive errors or restart unexpectedly
**Depends on**: Phase 3
**Requirements**: ALRT-01, ALRT-02
**Success Criteria** (what must be TRUE):
  1. A Grafana alert rule fires visibly in the Grafana Alerting UI when any service logs errors above the configured rate threshold
  2. A Grafana alert rule fires when any container restarts unexpectedly (restart count increment detected in Prometheus metrics)
  3. Both alert rules are provisioned as code and survive container recreation without manual reconfiguration
**Plans:** 1 plan

Plans:
- [ ] 04-01-PLAN.md — Provision error-rate and container-restart alert rules via Grafana unified alerting YAML

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Structured Logging | 3/3 | Complete   | 2026-03-04 |
| 2. Observability Infrastructure | 1/1 | Complete   | 2026-03-04 |
| 3. Grafana Dashboards | 2/2 | Complete   | 2026-03-05 |
| 4. Alerting | 1/1 | Complete | 2026-03-06 |
