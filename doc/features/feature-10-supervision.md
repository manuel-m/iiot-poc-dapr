# Feature: Supervision & Observability

Production-ready observability layer for the IIoT pipeline. Centralized log aggregation, container/host metrics, pre-built dashboards, and alerting — all provisioned as code with zero manual setup.

## Access Points

| Service | URL | Credentials |
|---|---|---|
| Grafana | http://localhost:3000 | admin / admin |
| Prometheus | http://localhost:9090 | — |
| Alloy UI | http://localhost:12345 | — |
| Loki API | http://localhost:3100 | — |

## What It Does

### Structured Logging (pino)

All 5 Node.js services (consumer, api, rule-engine, opcua-server, opcua-gateway) emit structured JSON logs via pino:

```json
{"level":"info","time":"2026-03-04T15:02:31.000Z","service":"consumer","msg":"Service started","port":3001}
```

- **Labels extracted by Alloy:** `service`, `level` — queryable in Loki as `{service="api", level="error"}`
- **LOG_LEVEL:** Configurable per service via environment variable (default: `info`)
- **High-volume sensor data** logged at `debug` level to avoid flooding Loki at 90 readings/second

### Log Aggregation (Loki + Alloy)

Grafana Alloy collects logs from all Docker containers via the Docker socket and pushes them to Loki.

- **Collection:** `loki.source.docker` — no Promtail dependency (EOL), no Docker logging driver (avoids startup coupling)
- **Label extraction:** Alloy parses pino JSON fields (`service`, `level`) into Loki labels
- **Retention:** 30 days with automatic compaction
- **Non-JSON logs** (Kafka, MongoDB, etc.) pass through with empty service/level labels
- **Init containers** (mongo-init, kafka-init, rule-engine-seed) are short-lived and may not appear in Loki

### Container & Host Metrics (Prometheus)

Prometheus scrapes two exporters every 15 seconds:

| Exporter | Metrics |
|---|---|
| cAdvisor | Container CPU usage, memory usage, restart counts, network I/O |
| Node Exporter | Host CPU, memory, disk, network |

cAdvisor accesses the Docker socket and cgroup filesystem to collect per-container resource metrics.

### Dashboards

Two pre-built Grafana dashboards are provisioned as JSON files. They survive `docker compose down -v` (file-based provisioning, not database-stored).

#### Log Overview (`iiot-log-overview`)

- **Variables:** Service (multi-select), Level (dropdown), Search (free text)
- **Panels:**
  - Log Volume by Service — `rate()` of log lines per service
  - Error Rate by Service — `rate()` filtered to `level="error"`
  - Log Level Distribution — stacked bar of `count_over_time()` by level
  - Log Stream — raw log lines with label filters

#### Container Health (`iiot-container-health`)

- **Row Groups:** Summary (Top 5), App Services, Dapr Sidecars (collapsed), Infrastructure (collapsed), Observability (collapsed)
- **Per-group Panels:**
  - CPU gauge (current %) + CPU time series (trend)
  - Memory gauge (current %) + Memory time series (trend)
  - Restart count time series (turns red at >= 1)

### Alerting

Two Grafana alert rules, provisioned as YAML. Read-only in the Grafana UI.

#### High Error Rate (ALRT-01)

- **Query:** LogQL `sum by (service) (rate({service=~".+"} | level="error" [5m]))`
- **Threshold:** > 0.05 errors/sec sustained for 5 minutes
- **Severity:** warning
- **Fires per service** — labels include `{{ $labels.service }}`

#### Container Restart Detected (ALRT-02)

- **Query:** PromQL `changes(container_start_time_seconds{name=~"iiot-.*", name!~".*init.*|.*seed.*"}[5m])`
- **Threshold:** > 0 (fires immediately on any restart)
- **Severity:** critical
- **Excludes:** init containers (mongo-init, kafka-init, rule-engine-seed)

## Architecture

```mermaid
graph LR
    subgraph "App Services (pino JSON → stdout)"
        S1["consumer"]
        S2["api"]
        S3["rule-engine"]
        S4["opcua-server"]
        S5["opcua-gateway"]
    end

    subgraph "Log Pipeline"
        DOCKER["Docker Engine"]
        ALLOY["Grafana Alloy"]
        LOKI["Loki"]
    end

    subgraph "Metrics Pipeline"
        CADVISOR["cAdvisor"]
        NODE_EXP["Node Exporter"]
        PROM["Prometheus"]
    end

    GRAFANA["Grafana"]

    S1 & S2 & S3 & S4 & S5 -->|stdout| DOCKER
    DOCKER -->|Docker socket| ALLOY
    ALLOY -->|push| LOKI
    LOKI --> GRAFANA

    DOCKER -->|cgroup stats| CADVISOR
    CADVISOR -->|scrape| PROM
    NODE_EXP -->|scrape| PROM
    PROM --> GRAFANA
```

## File Layout

```
observability/
  alloy/config.alloy                 # Docker log collection pipeline
  loki/loki-config.yaml              # Log storage config (30-day retention)
  prometheus/prometheus.yaml          # Scrape targets (cAdvisor, Node Exporter)
  grafana/provisioning/
    datasources/datasources.yaml     # Loki + Prometheus auto-provisioned
    dashboards/
      provider.yaml                  # File-based dashboard discovery
      json/
        log-overview.json            # Log analysis dashboard
        container-health.json        # Container health dashboard
    alerting/
      rules.yaml                     # Error rate + restart alert rules
```

All config files are mounted read-only into their respective containers.

## Docker Compose Services

| Service | Image | Container | Ports |
|---|---|---|---|
| `loki` | grafana/loki:3.4.2 | iiot-loki | 3100 |
| `alloy` | grafana/alloy:v1.13.2 | iiot-alloy | 12345 |
| `prometheus` | prom/prometheus:v3.2.1 | iiot-prometheus | 9090 |
| `cadvisor` | gcr.io/cadvisor/cadvisor:v0.52.1 | iiot-cadvisor | 8080 |
| `node-exporter` | prom/node-exporter:v1.9.0 | iiot-node-exporter | 9100 |
| `grafana` | grafana/grafana:12.4.0 | iiot-grafana | 3000 |

Named volumes: `loki-data`, `prometheus-data`, `grafana-data`.

## Key Design Decisions

| Decision | Rationale |
|---|---|
| Grafana Alloy over Promtail | Promtail reached EOL (2026-03-02); Alloy is the official successor |
| Docker socket collection over logging driver | Loki outage doesn't block container startup |
| Stable datasource UIDs (`loki`, `prometheus`) | Dashboard panels survive `docker compose down -v` cycles |
| pino per-service singleton (not shared package) | Avoids shared dependency complexity for 5-service CommonJS repo |
| Sensor data at `debug` level | Prevents flooding Loki at 90 readings/second |
| File-based dashboard provisioning | Dashboards are code; no manual Grafana configuration needed |
| Alert `execErrState: Error` (not `Alerting`) | Avoids false positives when datasource is temporarily unavailable |

## Useful Queries

### Loki (LogQL)

```logql
# All errors across services
{level="error"}

# Errors from a specific service
{service="rule-engine", level="error"}

# Full-text search
{service=~".+"} |= "timeout"

# Error rate per service (last 5 minutes)
sum by (service) (rate({service=~".+"} | level="error" [5m]))
```

### Prometheus (PromQL)

```promql
# Container CPU usage (%)
rate(container_cpu_usage_seconds_total{name=~"iiot-.*"}[5m]) * 100

# Container memory usage (bytes)
container_memory_usage_bytes{name=~"iiot-.*"}

# Container restarts in last hour
changes(container_start_time_seconds{name=~"iiot-.*"}[1h])

# Host CPU usage (%)
100 - (avg(rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100)
```
