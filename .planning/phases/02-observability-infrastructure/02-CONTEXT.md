# Phase 2: Observability Infrastructure - Context

**Gathered:** 2026-03-04
**Status:** Ready for planning

<domain>
## Phase Boundary

Deploy Loki, Prometheus, Grafana, Alloy, cAdvisor, and Node Exporter as Docker Compose services alongside the existing IIoT pipeline. Configure Alloy to collect all container logs into Loki and Prometheus to scrape container/host metrics. Named volumes for persistence. No dashboards (Phase 3) or alerting (Phase 4) — infrastructure only.

</domain>

<decisions>
## Implementation Decisions

### Retention & storage
- Loki: 30-day log retention (AGG-05) with explicit compaction config (retention_enabled: true, retention_period: 720h)
- Prometheus: 15-day metrics retention (default) — sufficient for container health data
- Loki uses filesystem storage with named Docker volume — no S3/MinIO complexity for POC
- Named volumes follow existing pattern (loki-data, prometheus-data, grafana-data) — persist across `docker compose down` but not `down -v` (matches kafka-data, influxdb-data, mongodb-data pattern)

### Network & ports
- Exposed on localhost: Grafana (:3000), Prometheus (:9090), Alloy (:12345) — all required by success criteria verification
- Loki not exposed externally — Grafana queries it via internal Docker network on :3100
- All observability services join the default docker-compose network (same as existing services)
- Grafana: anonymous access, auto-assign Viewer role — no login for local POC

### Alloy pipeline
- Labels extracted from pino JSON: `service` and `level` only (per STATE.md decision) — component stays in JSON body
- Dapr sidecar containers: collected with `service="dapr-sidecar"` label, relabel workaround ready for Alloy issue #1014
- Infrastructure containers (Kafka, MongoDB, InfluxDB, Mosquitto): collected into Loki with `service` label matching container name
- Non-JSON logs (infrastructure containers): raw ingest, no level parsing — keeps Alloy config simple
- Init containers (mongo-init, kafka-init, rule-engine-seed): won't appear in Loki due to loki.source.docker architectural limit — document in dashboards

### Resource limits
- No Docker memory/CPU limits on observability containers — matches existing pattern where no service has resource limits
- cAdvisor: standard host mounts (/var/run/docker.sock:ro, /sys:ro, /var/lib/docker:ro) for container metrics
- Node Exporter: standard host mounts (/proc:ro, /sys:ro) for host-level metrics (MET-02)
- Startup ordering: minimal depends_on — Alloy depends on Loki, Grafana depends on Loki + Prometheus; others start independently

### Claude's Discretion
- Exact Alloy River config syntax and pipeline stages
- Loki chunk/index configuration details beyond retention
- Prometheus scrape intervals for cAdvisor and Node Exporter
- Grafana provisioning directory structure
- cAdvisor and Node Exporter version selection

</decisions>

<specifics>
## Specific Ideas

- Datasource UIDs must be explicit stable strings in provisioning YAML — prevents dashboard breakage after `down -v` (decided during project setup)
- Alloy uses `loki.source.docker` so Loki being down never blocks container startup
- Grafana image: `grafana/grafana` v12.4.0+ (not deprecated `grafana/grafana-oss`)
- Alloy version: v1.13.2 (replaces EOL Promtail)

</specifics>

<code_context>
## Existing Code Insights

### Reusable Assets
- `docker-compose.yaml`: existing orchestration with named volumes pattern, health checks, depends_on chains
- `dapr/components/`: Dapr component YAML pattern for reference
- Per-service `logger.js` singletons: already emit pino NDJSON with service/level/component fields

### Established Patterns
- Named volumes: `kafka-data`, `influxdb-data`, `mongodb-data`, `mosquitto-data` — follow same pattern
- Health checks: Kafka uses shell script, MongoDB uses mongosh eval — new services can use HTTP checks
- Init containers: `kafka-init`, `mongo-init`, `rule-engine-seed` — one-shot containers that exit after setup
- Environment variables with inline defaults in docker-compose.yaml
- No resource limits on any existing container

### Integration Points
- docker-compose.yaml: add new service definitions alongside existing ~15 services
- Alloy needs Docker socket mount to discover and tail container logs
- Prometheus scrapes cAdvisor (:8080) and Node Exporter (:9100) endpoints
- Grafana provisioning: new directory structure for datasources YAML
- Makefile: may need updates if observability services need special handling

</code_context>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 02-observability-infrastructure*
*Context gathered: 2026-03-04*
