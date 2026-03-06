# IIoT Supervision & Observability

## What This Is

A supervision and observability layer for an existing IIoT event-driven sensor data pipeline. Centralizes logs from all containerized services (OPC UA server, gateway, consumer, rule-engine, API, and infrastructure) into Loki, exposes them through Grafana dashboards, and collects container health metrics via Prometheus — production-ready with retention policies, log rotation, persistent volumes, and alerting.

## Core Value

All service logs searchable in one place with Grafana, so operators can diagnose issues across the distributed pipeline without SSH-ing into individual containers.

## Requirements

### Validated

- ✓ Event-driven sensor pipeline with OPC UA, Dapr, Kafka, InfluxDB, MongoDB — existing
- ✓ OPC UA server simulating 30 machines × 3 sensors — existing
- ✓ OPC UA gateway with MonitoredItems subscription publishing to Kafka via Dapr — existing
- ✓ Consumer writing time-series data to InfluxDB — existing
- ✓ Rule engine evaluating thresholds and writing alerts to MongoDB — existing
- ✓ REST API + WebSocket server with SCADA tag registry — existing
- ✓ React dashboard with Process View, Alarm Manager, Tag Browser — existing

### Active

- [ ] Centralized log aggregation from all Docker containers into Loki
- [ ] Structured JSON logging from all Node.js backend services
- [ ] Grafana UI for browsing, searching, and filtering logs by service/level
- [ ] Container health metrics (CPU, memory, restart counts) via Prometheus
- [ ] Pre-built Grafana dashboards for logs and container health
- [ ] Log retention policies and rotation
- [ ] Persistent volumes for Loki and Grafana data
- [ ] Alerting on error rates and service failures

### Out of Scope

- Distributed tracing / OpenTelemetry — adds complexity beyond current needs
- Message throughput metrics (Kafka lag, pub/sub rates) — future enhancement
- OPC UA-specific metrics (subscription health, data change rates) — future enhancement
- Application-level metrics (request latency, error rates per endpoint) — future enhancement

## Context

- All services are Node.js 22 / Express 5, containerized with Docker Compose
- Currently services log to stdout with unstructured `console.log`
- 6+ application containers + infrastructure (Kafka, InfluxDB, MongoDB, Dapr sidecars)
- Loki + Grafana chosen for log aggregation (lightweight, fits Docker Compose well)
- Prometheus + cAdvisor for container health metrics
- Backend services need structured JSON logging (pino or similar) for Loki parsing
- Log collector (Promtail or Grafana Alloy) runs as dedicated container(s)

## Constraints

- **Stack**: Node.js ecosystem — logging library must be Node.js compatible (pino, winston)
- **Infrastructure**: Docker Compose only — no Kubernetes, no cloud-managed services
- **Existing services**: Must not break existing service behavior — logging changes are additive
- **Resource**: Supervision stack must be lightweight enough to run alongside existing services on a single machine

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Loki for log aggregation | Lightweight, native Grafana integration, Docker-friendly | — Pending |
| Grafana for log UI and dashboards | Industry standard, supports Loki + Prometheus data sources | — Pending |
| Prometheus + cAdvisor for container metrics | Standard container monitoring, Grafana-compatible | — Pending |
| Structured JSON logging for Node.js services | Enables label extraction and structured queries in Loki | — Pending |

---
*Last updated: 2026-03-04 after initialization*
