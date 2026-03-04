# Stack Research

**Domain:** Docker Compose observability — centralized logging, container metrics, dashboards
**Researched:** 2026-03-04
**Confidence:** HIGH (versions verified against official GitHub releases and Grafana docs)

---

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Grafana Loki | `3.6.7` | Log aggregation backend | Lightweight (index-only, no full-text index), native Grafana integration, stores logs on local filesystem — fits single-machine Docker Compose perfectly. Prometheus-like label model maps directly to service names and log levels. |
| Grafana | `12.4.0` | Log browsing UI + dashboard host | Industry standard. Single UI for Loki logs and Prometheus metrics. Supports provisioning-as-code: datasources and dashboards are mounted as YAML/JSON, so the setup is reproducible with zero manual clicks. |
| Prometheus | `3.10.0` | Metrics storage | The only production-grade time-series DB that cAdvisor exposes metrics to natively. Grafana has first-class Prometheus support. |
| Grafana Alloy | `1.13.2` | Log collector + cAdvisor exporter | Promtail's official replacement (Promtail reached EOL March 2026). One container handles: collecting container stdout logs via `loki.source.docker`, exposing container metrics via the built-in `prometheus.exporter.cadvisor` component, and relabeling. Eliminates need for a separate cAdvisor container. |

### Supporting Libraries (Node.js services)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `pino` | `^10.3.1` | Structured JSON logger for Node.js | Replace `console.log` in all backend services (api, opcua-gateway, consumer, rule-engine). Fastest Node.js logger; outputs JSON by default which Loki parses natively. |
| `pino-http` | `^11.0.0` | HTTP request/response logging middleware | Add to Express 5 apps for automatic structured logging of each request (method, path, status code, response time). Attaches `req.log` for per-request child loggers. |
| `pino-pretty` | `^13.x` | Human-readable log output for local dev | Dev-only. Transforms JSON log lines into readable colour output. Never run in production — it adds overhead and breaks JSON parsing. |

### Infrastructure Containers

| Container Image | Version Tag | Purpose | Notes |
|-----------------|-------------|---------|-------|
| `grafana/loki` | `3.6.7` | Log storage | Single-binary mode sufficient for this scale. Pin exact version. |
| `grafana/grafana` | `12.4.0` | Dashboards and log UI | Use `grafana/grafana` (not deprecated `grafana/grafana-oss`) per Grafana's own announcement starting 12.4.0. |
| `prom/prometheus` | `v3.10.0` | Metrics TSDB | Alloy remote-writes to this; Grafana reads from it. |
| `grafana/alloy` | `v1.13.2` | Log collector + metrics exporter | Single container replaces both Promtail and cAdvisor containers. Requires Docker socket mount. |

---

## Installation (Node.js services)

```bash
# Add to each backend service (api, opcua-gateway, consumer, rule-engine)
pnpm add pino pino-http

# Dev dependency only — never in production images
pnpm add -D pino-pretty
```

No new infrastructure packages are installed via npm — Loki, Grafana, Prometheus, and Alloy are Docker images added to docker-compose.yaml.

---

## Alternatives Considered

| Recommended | Alternative | Why Not |
|-------------|-------------|---------|
| Grafana Alloy | Promtail | Promtail reached End-of-Life on March 2, 2026. Officially deprecated since February 13, 2025. Alloy is its direct replacement with a migration CLI (`alloy convert`). No new deployments should use Promtail. |
| Grafana Alloy (built-in cAdvisor) | Separate `gcr.io/cadvisor/cadvisor` container | Alloy embeds cAdvisor via `prometheus.exporter.cadvisor`. Eliminates one container and one scrape config. The embedded version is based on cAdvisor v0.47.0 (not the latest v0.56.2), but covers all required metrics: CPU, memory, network, restart counts. Only use a separate container if you need metrics exclusive to v0.56.x. |
| Loki Docker log driver | Loki Docker logging driver plugin | The plugin has a known Docker daemon deadlock bug: if Loki is unreachable, the Docker daemon waits indefinitely before removing a container. Grafana's own docs recommend Alloy/Promtail instead for production. |
| `pino` | `winston` | Winston is 5-10x slower than pino in benchmarks. Winston's config API is more complex. Both produce JSON, but pino is the current industry choice for high-throughput Node.js services. |
| `pino` | `console.log` + JSON.stringify | `console.log` is synchronous and blocks the event loop; pino uses asynchronous I/O. Structured fields (service name, level, timestamp) are not automatic with console.log. |
| Prometheus (standalone) | InfluxDB for metrics | InfluxDB is already in the stack for sensor time-series. Mixing two metrics stores adds query complexity and Grafana datasource overhead. Prometheus is the standard container-metrics backend. |

---

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| `grafana/promtail` | EOL March 2, 2026. No new features, security fixes only through EOL, then nothing. | `grafana/alloy` |
| `grafana/grafana-oss` Docker image | Grafana announced this image will no longer be updated from release 12.4.0 onwards. | `grafana/grafana` |
| Loki Docker logging driver plugin | Daemon deadlock risk when Loki is unavailable; poor production reliability. Grafana docs explicitly recommend against it for production. | Alloy's `loki.source.docker` component |
| `pino-loki` npm transport | Sends logs directly from Node.js process to Loki over HTTP on every write, creating application-to-infrastructure coupling. If Loki is down, logs are lost. Requires Node 20+. | Alloy reading container stdout via Docker socket — decoupled, no app changes needed beyond stdout JSON |
| OpenTelemetry collector | Heavyweight; adds distributed tracing complexity. Out of scope per PROJECT.md. | Alloy handles logs and metrics without OTLP complexity |
| Elasticsearch / ELK stack | 10x the RAM and disk footprint of Loki. Overkill for single-machine Docker Compose. | Loki |

---

## Stack Patterns by Variant

**If structured logging should not push directly to Loki (recommended):**
- Use pino writing JSON to stdout
- Alloy reads stdout via Docker socket (`loki.source.docker`)
- Application is decoupled from observability stack — Loki downtime does not affect service

**If a service needs per-request correlation IDs:**
- Use `pino-http` middleware with `genReqId` option to attach request IDs
- Child logger (`req.log.info(...)`) propagates the request ID to every log line within a request

**If Alloy's embedded cAdvisor is insufficient (version gap):**
- Add `gcr.io/cadvisor/cadvisor:v0.56.2` as a separate container
- Configure Prometheus to scrape it on port 8080
- Remove `prometheus.exporter.cadvisor` from Alloy config

---

## Version Compatibility

| Package | Compatible With | Notes |
|---------|-----------------|-------|
| `pino@^10.3.1` | Node.js 20+ | pino v10.0.0 dropped Node 18 support. Project uses Node 22 — compatible. |
| `pino-http@^11.0.0` | `pino@^10.x`, Express 5.x | pino-http v11 targets pino v10. Express 5 middleware signature unchanged from v4 — compatible. |
| `grafana/alloy:v1.13.2` | `grafana/loki:3.6.x`, `prom/prometheus:v3.x` | Alloy v1.13.x uses Loki push API v1 and standard Prometheus remote_write — no compatibility issues. |
| `grafana/loki:3.6.7` | Schema v13, TSDB index, 24h index period | Retention requires index period = 24h. This is the default in Loki 3.x schema configs. |
| `grafana/grafana:12.4.0` | Loki 3.x, Prometheus 3.x | Grafana 12 includes updated Loki datasource supporting Loki 3.x query syntax (LogQL). |
| `prom/prometheus:v3.10.0` | Alloy remote_write, Grafana datasource | Prometheus 3.x remote_write protocol is backward-compatible. Grafana supports Prometheus 3.x datasource. |

---

## Alloy Configuration Pattern (Docker Compose)

Alloy uses a single `config.alloy` file (HCL syntax). The minimal pattern for this project:

```hcl
// Discover all running Docker containers
discovery.docker "containers" {
  host = "unix:///var/run/docker.sock"
}

// Relabel: strip leading slash from container name -> use as service label
discovery.relabel "container_labels" {
  targets = discovery.docker.containers.targets
  rule {
    source_labels = ["__meta_docker_container_name"]
    regex         = "/(.*)"
    target_label  = "service"
  }
}

// Collect container stdout/stderr logs -> forward to Loki
loki.source.docker "stdout" {
  host          = "unix:///var/run/docker.sock"
  targets       = discovery.relabel.container_labels.output
  forward_to    = [loki.write.default.receiver]
  relabel_rules = discovery.relabel.container_labels.rules
}

// Write logs to Loki
loki.write "default" {
  endpoint {
    url = "http://loki:3100/loki/api/v1/push"
  }
}

// Expose cAdvisor container metrics (built-in, no separate container needed)
prometheus.exporter.cadvisor "docker" {
  docker_host = "unix:///var/run/docker.sock"
}

// Scrape the built-in cAdvisor exporter
prometheus.scrape "cadvisor" {
  targets    = prometheus.exporter.cadvisor.docker.targets
  forward_to = [prometheus.remote_write.prom.receiver]
  scrape_interval = "10s"
}

// Send metrics to Prometheus
prometheus.remote_write "prom" {
  endpoint {
    url = "http://prometheus:9090/api/v1/write"
  }
}
```

**Note:** `prometheus.exporter.cadvisor` only works on Linux — confirmed compatible with this project's Linux/WSL2 target environment.

---

## Loki Retention Configuration

For a single-binary Docker Compose deployment with retention, the minimum required config:

```yaml
# loki-config.yaml
limits_config:
  retention_period: 720h   # 30 days

compactor:
  working_directory: /data/loki/retention
  retention_enabled: true
  delete_request_store: filesystem
  compaction_interval: 10m

schema_config:
  configs:
    - from: "2024-01-01"
      store: tsdb
      object_store: filesystem
      schema: v13
      index:
        prefix: index_
        period: 24h          # REQUIRED: retention only works with 24h index period
```

---

## Grafana Provisioning Pattern

Grafana supports code-based provisioning. No manual UI clicks needed:

```
grafana/
  provisioning/
    datasources/
      loki.yaml        # auto-adds Loki datasource on startup
      prometheus.yaml  # auto-adds Prometheus datasource on startup
    dashboards/
      dashboards.yaml  # tells Grafana where to scan for JSON files
      containers.json  # pre-built cAdvisor dashboard (ID 19908 export)
      logs.json        # pre-built Loki Explore-equivalent dashboard
```

---

## Pre-Built Grafana Dashboard IDs

| Dashboard | Grafana ID | What It Shows |
|-----------|------------|---------------|
| cAdvisor Docker Insights | `19908` | CPU, memory, network, I/O per container; restart counts |
| Docker Container Monitoring | `193` | General Docker metrics from cAdvisor/Prometheus |
| Loki logs explorer | N/A (built-in Explore) | Use Grafana Explore with LogQL queries — no separate dashboard needed for log browsing |

---

## Sources

- Loki releases: https://github.com/grafana/loki/releases — v3.6.7 confirmed as latest stable (Feb 23, 2026)
- Grafana releases: https://github.com/grafana/grafana/releases — v12.4.0 confirmed latest stable (Feb 25, 2026)
- Prometheus releases: https://github.com/prometheus/prometheus/releases — v3.10.0 confirmed latest stable (Feb 24, 2026)
- Grafana Alloy releases: https://github.com/grafana/alloy/releases — v1.13.2 confirmed latest stable (Feb 23, 2026)
- cAdvisor releases: https://github.com/google/cadvisor/releases — v0.56.2 latest standalone (Jan 16, 2025)
- pino releases: https://github.com/pinojs/pino/releases — v10.3.1 latest stable (Feb 9, 2025)
- pino-http npm: https://www.npmjs.com/package/pino-http — v11.0.0 latest
- pino-loki npm: https://www.npmjs.com/package/pino-loki — v3.0.0 latest (NOT recommended for this project — use Alloy instead)
- Promtail EOL announcement: https://community.grafana.com/t/docker-promtail-or-alloy/147833 — EOL March 2, 2026 confirmed
- Alloy Docker monitoring docs: https://grafana.com/docs/alloy/latest/monitor/monitor-docker-containers/
- Alloy loki.source.docker: https://grafana.com/docs/alloy/latest/reference/components/loki/loki.source.docker/
- Alloy prometheus.exporter.cadvisor: https://grafana.com/docs/alloy/latest/reference/components/prometheus/prometheus.exporter.cadvisor/
- Loki Docker driver limitations: https://grafana.com/docs/loki/latest/send-data/docker-driver/ — deadlock risk confirmed in official docs
- Loki retention docs: https://grafana.com/docs/loki/latest/operations/storage/retention/
- Grafana Docker image change (grafana-oss deprecation): https://grafana.com/docs/grafana/latest/setup-grafana/installation/docker/
- Grafana provisioning docs: https://grafana.com/docs/grafana/latest/administration/provisioning/
- cAdvisor dashboard 19908: https://grafana.com/grafana/dashboards/19908-docker-container-monitoring-with-prometheus-and-cadvisor/
- Migration from Promtail to Alloy: https://grafana.com/docs/alloy/latest/set-up/migrate/from-promtail/

---

*Stack research for: Docker Compose observability (Loki + Grafana + Prometheus + Alloy)*
*Researched: 2026-03-04*
