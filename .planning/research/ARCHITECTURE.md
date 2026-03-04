# Architecture Research

**Domain:** Docker Compose observability stack (logs + container metrics)
**Researched:** 2026-03-04
**Confidence:** HIGH — based on official Grafana docs, Prometheus docs, and verified community patterns

## Standard Architecture

### System Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                      Existing IIoT Pipeline                         │
│  opcua-server  opcua-gateway  consumer  rule-engine  api  dashboard │
│  kafka  influxdb  mongodb  dapr-sidecars (10+ containers total)     │
└──────────────────────────┬──────────────────────────────────────────┘
                           │ stdout logs (Docker json-file driver)
                           │ container metrics (Docker socket)
                           ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      Collection Layer                               │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │                    Grafana Alloy                             │  │
│  │  discovery.docker ──► loki.source.docker ──► loki.write     │  │
│  │  prometheus.exporter.cadvisor ──► prometheus.scrape          │  │
│  │  (mounts /var/run/docker.sock, port 12345 for UI)           │  │
│  └───────────────────────────┬──────────────────────┬───────────┘  │
└──────────────────────────────┼──────────────────────┼──────────────┘
                               │ logs (HTTP push)     │ metrics (remote_write)
                               ▼                      ▼
┌──────────────────────────────────────────────────────────────────────┐
│                       Storage Layer                                  │
│                                                                      │
│  ┌───────────────────┐              ┌────────────────────────────┐  │
│  │       Loki        │              │        Prometheus          │  │
│  │  (port 3100)      │              │        (port 9090)         │  │
│  │  log storage +    │              │  metrics storage +         │  │
│  │  LogQL query API  │              │  PromQL query API          │  │
│  │  vol: loki-data   │              │  vol: prometheus-data      │  │
│  └───────────────────┘              └────────────────────────────┘  │
└───────────────┬──────────────────────────────┬───────────────────────┘
                │ LogQL queries                │ PromQL queries
                ▼                              ▼
┌──────────────────────────────────────────────────────────────────────┐
│                    Visualization Layer                               │
│                                                                      │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │                       Grafana                               │    │
│  │  (port 3000)                                                │    │
│  │  datasources:  Loki → http://loki:3100                     │    │
│  │                Prometheus → http://prometheus:9090          │    │
│  │  provisioning: /etc/grafana/provisioning/datasources/       │    │
│  │                /etc/grafana/provisioning/dashboards/        │    │
│  │  vol: grafana-data                                          │    │
│  └─────────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Port | Key Mounts |
|-----------|----------------|------|------------|
| Grafana Alloy | Unified collector: discovers containers via Docker socket, collects stdout/stderr logs and container metrics (replaces Promtail + standalone cAdvisor) | 12345 (UI) | `/var/run/docker.sock`, `config.alloy` |
| Loki | Log aggregation storage: receives log streams, indexes by labels, serves LogQL queries | 3100 | `loki-data` volume |
| Prometheus | Metrics time-series storage: scrapes targets, stores metrics, serves PromQL queries | 9090 | `prometheus-data` volume, `prometheus.yml` |
| Grafana | Visualization: auto-provisions datasources from YAML, renders dashboards, supports alerting | 3000 | `grafana-data` volume, `provisioning/` dir |

## Recommended Project Structure

```
observability/
├── alloy/
│   └── config.alloy          # Alloy pipeline: Docker log discovery + cAdvisor metrics
├── loki/
│   └── loki-config.yaml      # Loki monolithic mode, filesystem storage
├── prometheus/
│   └── prometheus.yml        # Scrape config (Prometheus self + any static targets)
└── grafana/
    └── provisioning/
        ├── datasources/
        │   └── datasources.yaml  # Auto-provisions Loki + Prometheus datasources
        └── dashboards/
            ├── dashboards.yaml   # Dashboard provider config (points to JSON dir)
            ├── logs.json         # Pre-built log explorer dashboard
            └── containers.json   # Pre-built container metrics dashboard
```

Added to root `docker-compose.yaml`:
```
docker-compose.yaml   # Adds: alloy, loki, prometheus, grafana services
```

### Structure Rationale

- **observability/:** Isolated from application services — clean separation means the stack can be toggled by commenting out a Compose `include` or profile
- **alloy/config.alloy:** Single config drives both log collection and metrics scraping; Alloy's HCL format is the Grafana-supported successor to promtail YAML
- **grafana/provisioning/:** Auto-provisions datasources and dashboards on first start; eliminates manual UI setup and keeps config in version control

## Architectural Patterns

### Pattern 1: Alloy as Unified Collector (Replaces Promtail + cAdvisor)

**What:** Grafana Alloy runs a single agent that handles both log collection (`loki.source.docker`) and container metrics (`prometheus.exporter.cadvisor`), both via the Docker socket.

**When to use:** Any new Docker Compose observability setup from 2025 onward. Promtail reached EOL on 2026-03-02 and is no longer developed. Alloy is the official successor.

**Trade-offs:**
- Pro: One container, one config file, one maintenance surface
- Pro: Active development, OpenTelemetry-aligned
- Con: HCL (River) config format is different from YAML — small learning curve
- Con: Slightly more resource usage than Promtail alone

**Example (config.alloy):**
```hcl
// Discover all running Docker containers
discovery.docker "containers" {
  host = "unix:///var/run/docker.sock"
}

// Relabel: extract compose_service from container name metadata
discovery.relabel "containers" {
  targets = discovery.docker.containers.targets
  rule {
    source_labels = ["__meta_docker_container_label_com_docker_compose_service"]
    target_label  = "service"
  }
  rule {
    source_labels = ["__meta_docker_container_name"]
    regex         = "/(.*)"
    target_label  = "container"
  }
}

// Collect logs from all discovered containers
loki.source.docker "default" {
  host       = "unix:///var/run/docker.sock"
  targets    = discovery.relabel.containers.output
  labels     = { "job" = "docker" }
  forward_to = [loki.write.default.receiver]
}

// cAdvisor metrics from Docker socket (no separate container needed)
prometheus.exporter.cadvisor "docker" {
  docker_host      = "unix:///var/run/docker.sock"
  storage_duration = "5m"
}

prometheus.scrape "cadvisor" {
  targets        = prometheus.exporter.cadvisor.docker.targets
  forward_to     = [prometheus.remote_write.prom.receiver]
  scrape_interval = "15s"
}

// Push metrics to Prometheus remote write
prometheus.remote_write "prom" {
  endpoint {
    url = "http://prometheus:9090/api/v1/write"
  }
}

// Push logs to Loki
loki.write "default" {
  endpoint {
    url = "http://loki:3100/loki/api/v1/push"
  }
}
```

### Pattern 2: Grafana Provisioning via Files

**What:** Grafana auto-loads datasources and dashboard definitions from YAML/JSON files in `/etc/grafana/provisioning/` on startup.

**When to use:** Always, in Docker Compose. Avoids UI-only configuration that is lost on container recreation.

**Trade-offs:**
- Pro: Configuration is version-controlled and reproducible
- Pro: No manual setup step on fresh `docker compose up`
- Con: Dashboard JSON files are verbose; edits via UI must be exported and committed

**Example (provisioning/datasources/datasources.yaml):**
```yaml
apiVersion: 1
datasources:
  - name: Loki
    type: loki
    access: proxy
    url: http://loki:3100
    isDefault: false
  - name: Prometheus
    type: prometheus
    access: proxy
    url: http://prometheus:9090
    isDefault: true
```

### Pattern 3: Loki Monolithic (Single Binary) Mode

**What:** Loki runs all components (ingester, querier, distributor, compactor) in a single process with filesystem storage. No object storage (MinIO, S3) required.

**When to use:** Docker Compose, single-machine deployments, PoC environments. The Grafana quickstart microservice mode (which uses Loki Read/Write/Backend + MinIO gateway) is overkill for this use case.

**Trade-offs:**
- Pro: Single container, simple config, no external object store
- Pro: Suitable for 10-100 containers at 1-2 second log intervals
- Con: Not horizontally scalable; disk fills if retention not configured
- Con: All-or-nothing restart (no rolling updates)

**Example (loki-config.yaml):**
```yaml
auth_enabled: false

server:
  http_listen_port: 3100
  grpc_listen_port: 9096

common:
  instance_addr: 127.0.0.1
  path_prefix: /loki
  storage:
    filesystem:
      chunks_directory: /loki/chunks
      rules_directory: /loki/rules
  replication_factor: 1
  ring:
    kvstore:
      store: inmemory

schema_config:
  configs:
    - from: 2020-10-24
      store: tsdb
      object_store: filesystem
      schema: v13
      index:
        prefix: index_
        period: 24h

limits_config:
  retention_period: 744h   # 31 days

compactor:
  working_directory: /loki/compactor
  retention_enabled: true
```

## Data Flow

### Log Pipeline (Container stdout → Grafana)

```
App Container (stdout/stderr)
    ↓ Docker json-file log driver writes to /var/lib/docker/containers/<id>/<id>-json.log
Docker Daemon
    ↓ Docker socket: /var/run/docker.sock
Grafana Alloy (loki.source.docker)
    ↓ Discovers containers, attaches labels (service, container, job)
    ↓ Reads live log stream from Docker API
    ↓ Applies relabeling: __meta_docker_container_label_com_docker_compose_service → service label
    ↓ HTTP POST to http://loki:3100/loki/api/v1/push
Loki
    ↓ Indexes by label set (stream), stores chunks on filesystem
    ↓ LogQL query response
Grafana (Explore / Dashboard panels)
    ↓ Rendered in browser
Operator
```

### Metrics Pipeline (Container stats → Grafana)

```
Docker Daemon (container stats API)
    ↓ Docker socket: /var/run/docker.sock
Grafana Alloy (prometheus.exporter.cadvisor)
    ↓ Exposes container_cpu_usage_seconds_total, container_memory_usage_bytes,
    ↓   container_network_receive_bytes_total, container_fs_usage_bytes
    ↓ Prometheus remote_write to http://prometheus:9090/api/v1/write
Prometheus
    ↓ Stores TSDB on filesystem volume
    ↓ PromQL query response
Grafana (Dashboard panels)
    ↓ Rendered in browser
Operator
```

### Key Data Flows Summary

1. **Log ingestion:** All container stdout → Docker socket → Alloy → Loki push API (port 3100) — push-based, Alloy initiates
2. **Metrics scrape:** Alloy exposes cAdvisor metrics internally → Alloy remote-writes to Prometheus — Alloy initiates both collection and write
3. **Visualization:** Grafana queries Loki (LogQL, port 3100) and Prometheus (PromQL, port 9090) — Grafana initiates on user request or dashboard refresh
4. **Provisioning:** Grafana reads YAML files from `/etc/grafana/provisioning/` at startup — filesystem read, no network

## Component Build Order (Dependencies)

The observability components have clear startup dependencies that map directly to implementation phases:

```
Phase 1 — Storage backends (no dependencies on each other):
  Loki           ← no deps within observability stack
  Prometheus     ← no deps within observability stack

Phase 2 — Collection (depends on storage being ready):
  Grafana Alloy  ← needs Loki and Prometheus reachable to push/write

Phase 3 — Visualization (depends on storage being populated):
  Grafana        ← needs Loki and Prometheus as datasources
                 ← datasource provisioning can be done even before data exists
```

In `docker-compose.yaml`, this translates to:
```yaml
alloy:
  depends_on:
    loki:
      condition: service_healthy
    prometheus:
      condition: service_started

grafana:
  depends_on:
    loki:
      condition: service_started
    prometheus:
      condition: service_started
```

**Implementation order:** Add Loki + Prometheus first (verify they start), then Alloy (verify logs flow), then Grafana with provisioning (verify dashboards render).

## Anti-Patterns

### Anti-Pattern 1: Using Loki Docker Logging Driver

**What people do:** Configure the Docker daemon to use `loki` as the logging driver per-container or globally (`"log-driver": "loki"`).

**Why it's wrong:** If Loki is down or slow, container startup blocks because Docker needs the logging driver to initialize before starting the container. This creates a hard dependency: if your observability stack is degraded, your application containers also fail to start.

**Do this instead:** Use Alloy with `loki.source.docker` or file-based collection from `/var/lib/docker/containers`. Observability collection is decoupled — containers start regardless of Loki's health.

### Anti-Pattern 2: Using Grafana Microservice Mode (Read/Write/Backend) in Docker Compose

**What people do:** Copy the Grafana quickstart `docker-compose.yaml` which runs Loki in microservice mode with a MinIO gateway and nginx router — nine services total for the logging stack alone.

**Why it's wrong:** Microservice mode is designed for Kubernetes horizontal scaling. In Docker Compose on a single machine, it adds 6+ extra containers with no benefit, significant memory overhead, and a complex config (nginx routing, tenant headers, MinIO bucket setup).

**Do this instead:** Use Loki monolithic mode (`-target=all`, single binary) with filesystem storage. One container, one config file, suitable for up to ~100 containers.

### Anti-Pattern 3: Using Promtail in 2026

**What people do:** Follow older tutorials (pre-2025) that use `grafana/promtail` as the log shipper.

**Why it's wrong:** Promtail reached EOL on 2026-03-02. No new features, and security patches are not guaranteed beyond EOL. Community resources are shifting to Alloy.

**Do this instead:** Use Grafana Alloy (`grafana/alloy`). The `loki.source.docker` component is the direct replacement, and `alloy convert` can migrate existing Promtail YAML configs to Alloy HCL format.

### Anti-Pattern 4: Storing Grafana Dashboards Only in the UI

**What people do:** Build dashboards in the Grafana UI and rely on `grafana-data` volume persistence.

**Why it's wrong:** If the volume is removed or recreated, all dashboards are lost. Dashboard state cannot be reviewed in git diffs or shared across team members.

**Do this instead:** Export dashboards as JSON and commit them to the repo under `observability/grafana/provisioning/dashboards/`. Grafana auto-loads them on start.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Existing Docker containers | Alloy reads Docker socket — zero changes to existing services | Containers need no labels; all stdout/stderr is collected automatically |
| Docker daemon | Alloy mounts `/var/run/docker.sock` (read-only sufficient for log collection) | Some Linux distros require `privileged: true` or group membership for socket access |
| Node.js services (pino) | Pino writes structured JSON to stdout; Alloy/Loki `stage.json` pipeline parses it | Pino's default output is NDJSON — compatible with Loki JSON pipeline stage |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| Alloy → Loki | HTTP POST to `/loki/api/v1/push` (port 3100) | Alloy manages batching and retry; no extra buffering needed |
| Alloy → Prometheus | HTTP remote_write to `/api/v1/write` (port 9090) | Requires `--web.enable-remote-write-receiver` flag on Prometheus |
| Grafana → Loki | HTTP LogQL queries to port 3100 | Service name `loki` resolves via Docker Compose internal DNS |
| Grafana → Prometheus | HTTP PromQL queries to port 9090 | Service name `prometheus` resolves via Docker Compose internal DNS |
| Grafana → host | Browser accesses Grafana at `localhost:3000` | Only Grafana is exposed to host; storage and collection are internal-only |

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|--------------------------|
| Current (10-15 containers, dev) | Monolithic Loki + filesystem storage. Single Alloy instance. All on one machine. |
| Moderate (20-50 containers, persistent) | Add Loki retention policy + compactor. Increase Prometheus storage retention. Consider named volumes vs bind mounts for data dirs. |
| Large (50+ containers, prod) | Consider Loki with S3/GCS object store (still monolithic but remote storage). Separate Prometheus into its own machine. Add Alertmanager for alert routing. |

### Scaling Priorities

1. **First bottleneck:** Loki disk usage. Without a retention policy, `/loki/chunks` grows unbounded. Mitigation: configure `retention_period: 744h` (31 days) in `limits_config` and enable the compactor.
2. **Second bottleneck:** Alloy memory if container count grows large. Mitigation: adjust `storage_duration` in `prometheus.exporter.cadvisor` and reduce scrape interval.

## Sources

- [Grafana Alloy — Monitor Docker Containers](https://grafana.com/docs/alloy/latest/monitor/monitor-docker-containers/) (official, HIGH confidence)
- [loki.source.docker component reference](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.source.docker/) (official, HIGH confidence)
- [Install Loki with Docker or Docker Compose](https://grafana.com/docs/loki/latest/setup/install/docker/) (official, HIGH confidence)
- [Grafana provisioning documentation](https://grafana.com/docs/grafana/latest/administration/provisioning/) (official, HIGH confidence)
- [Promtail deprecation — EOL 2026-03-02](https://grafana.com/docs/loki/latest/send-data/promtail/) (official, HIGH confidence)
- [Grafana Agent to Alloy migration announcement](https://grafana.com/blog/2024/04/09/grafana-agent-to-grafana-alloy-opentelemetry-collector-faq/) (official, HIGH confidence)
- [Prometheus cAdvisor guide](https://prometheus.io/docs/guides/cadvisor/) (official, HIGH confidence)
- [Promtail Docker container log collection gist](https://gist.github.com/ruanbekker/c6fa9bc6882e6f324b4319c5e3622460) (community, MEDIUM confidence)
- [Prometheus + Grafana + Loki with docker-compose](https://susi.dev/blog/prometheus-grafana-loki-with-docker-compose) (community, MEDIUM confidence)
- [Grafana Alloy Docker log collection practical guide](https://kycha-blog.org/posts/practical-guide-grafana-alloy-loki-docker) (community, MEDIUM confidence)
- [Modern Logging with Grafana Alloy + Loki](https://dev.to/sharonkynu/modern-logging-with-grafana-alloy-loki-53ll) (community, MEDIUM confidence)

---
*Architecture research for: Docker Compose observability stack (Loki + Grafana + Prometheus + Alloy)*
*Researched: 2026-03-04*
