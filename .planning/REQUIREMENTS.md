# Requirements: IIoT Supervision & Observability

**Defined:** 2026-03-04
**Core Value:** All service logs searchable in one place with Grafana, so operators can diagnose issues across the distributed pipeline without SSH-ing into individual containers.

## v1 Requirements

### Structured Logging

- [x] **LOG-01**: All Node.js backend services emit structured JSON logs via pino to stdout
- [x] **LOG-02**: Log entries include level, timestamp, service name, and message fields
- [x] **LOG-03**: Existing console.log calls replaced with pino logger across all services

### Log Aggregation

- [x] **AGG-01**: All Docker container logs collected into Loki via Grafana Alloy
- [x] **AGG-02**: Operator can filter logs by service name in Grafana
- [x] **AGG-03**: Operator can filter logs by level (error, warn, info) in Grafana
- [x] **AGG-04**: Operator can full-text search across all service logs in Grafana
- [x] **AGG-05**: Log retention configured at 30 days with automatic cleanup

### Container Metrics

- [x] **MET-01**: Container CPU, memory, and restart counts collected via cAdvisor + Prometheus
- [x] **MET-02**: Host-level CPU, memory, and disk metrics collected via Node Exporter

### Dashboards

- [x] **DASH-01**: Pre-built Grafana log overview dashboard with service and level filters
- [x] **DASH-02**: Pre-built Grafana container health dashboard with CPU/memory/restart panels
- [x] **DASH-03**: Log-level distribution panel showing errors over time per service
- [x] **DASH-04**: Log volume panel showing ingestion rate per service
- [x] **DASH-05**: Grafana datasources auto-provisioned on first launch (no manual setup)
- [x] **DASH-06**: All dashboards provisioned as code (survive container recreation)

### Infrastructure

- [x] **INFRA-01**: Loki, Grafana, Prometheus, Alloy run as dedicated Docker Compose services
- [x] **INFRA-02**: Persistent named volumes for Loki, Grafana, and Prometheus data
- [x] **INFRA-03**: Observability stack starts with `docker compose up` alongside existing services

### Alerting

- [x] **ALRT-01**: Grafana alert fires when error rate exceeds threshold for any service
- [x] **ALRT-02**: Grafana alert fires when a container restarts unexpectedly

## v2 Requirements

### Enhanced Metrics

- **MET-03**: Kafka consumer lag and topic throughput metrics
- **MET-04**: OPC UA subscription health and data change rate metrics
- **MET-05**: Per-endpoint request latency histograms

### Advanced Visualization

- **DASH-07**: Correlation links from metric spikes to logs at the same timestamp
- **DASH-08**: Distributed tracing via OpenTelemetry + Tempo

## Out of Scope

| Feature | Reason |
|---------|--------|
| Distributed tracing (OpenTelemetry/Tempo) | Multi-week instrumentation effort with no value until pipeline has measurable latency problems |
| Kafka exporter metrics | Scope creep; log volume trends are sufficient for this POC scale |
| Application-level APM (per-route latency) | Requires per-route code changes; error-rate alerting catches failures without the overhead |
| Multi-tenant Loki | Single team, single environment — adds complexity with zero value |
| Promtail | EOL as of 2026-03-02; Grafana Alloy is the official successor |
| Loki Docker logging driver | Creates hard startup dependency — Loki down = all containers fail to start |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| LOG-01 | Phase 1 | Complete |
| LOG-02 | Phase 1 | Complete |
| LOG-03 | Phase 1 | Complete |
| AGG-01 | Phase 2 | Complete |
| AGG-02 | Phase 3 | Complete |
| AGG-03 | Phase 3 | Complete |
| AGG-04 | Phase 3 | Complete |
| AGG-05 | Phase 2 | Complete |
| MET-01 | Phase 2 | Complete |
| MET-02 | Phase 2 | Complete |
| DASH-01 | Phase 3 | Complete |
| DASH-02 | Phase 3 | Complete |
| DASH-03 | Phase 3 | Complete |
| DASH-04 | Phase 3 | Complete |
| DASH-05 | Phase 3 | Complete |
| DASH-06 | Phase 3 | Complete |
| INFRA-01 | Phase 2 | Complete |
| INFRA-02 | Phase 2 | Complete |
| INFRA-03 | Phase 2 | Complete |
| ALRT-01 | Phase 4 | Complete |
| ALRT-02 | Phase 4 | Complete |

**Coverage:**
- v1 requirements: 21 total
- Mapped to phases: 21
- Unmapped: 0 ✓

---
*Requirements defined: 2026-03-04*
*Last updated: 2026-03-04 after roadmap creation*
