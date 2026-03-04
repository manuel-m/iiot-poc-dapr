# Project Research Summary

**Project:** IIoT POC Dapr — Docker Compose Observability Layer
**Domain:** Centralized logging, container metrics, and dashboarding for an IIoT event-driven pipeline
**Researched:** 2026-03-04
**Confidence:** HIGH

## Executive Summary

This project adds a production-quality observability stack — centralized logs, container metrics, and Grafana dashboards — to an existing Docker Compose IIoT pipeline (OPC UA server, gateway, Kafka, consumer, rule-engine, API, MongoDB, InfluxDB, Dapr sidecars). The canonical 2026 approach is a four-component stack: Grafana Alloy as the unified log and metrics collector, Loki for log storage, Prometheus for metrics storage, and Grafana for visualization. All four are Docker images added to the existing `docker-compose.yaml`. The application services need one code change: replace `console.log` with `pino` so their stdout output is structured JSON that Loki can parse by label.

The recommended architecture is strictly pull-side decoupled: Alloy reads container stdout via the Docker socket (`loki.source.docker`), so Loki being down never prevents application containers from starting. Grafana is provisioned entirely from YAML and JSON files committed to the repo — no manual UI setup. This makes the observability stack reproducible on a fresh `docker compose up` with zero clicks. Loki runs in monolithic single-binary mode with filesystem storage, which is correct and sufficient for a single-machine Docker Compose deployment serving 10–15 containers at the current sensor data rate (~45 messages/second).

The primary risks are configuration traps that look correct but silently fail: using the Loki Docker logging driver (hard dependency on Loki for container startup), using Promtail instead of Alloy (Promtail reached End-of-Life March 2, 2026), omitting log retention (disk fills silently), and extracting high-cardinality OPC UA fields like `node_id` as Loki stream labels (causes index explosion). All of these pitfalls have clear, well-documented prevention strategies and must be addressed at setup time — they are expensive to fix retroactively.

## Key Findings

### Recommended Stack

The stack is a mature, well-integrated Grafana Labs ecosystem. Version selection is deterministic: pin exact versions (Loki `3.6.7`, Grafana `12.4.0`, Prometheus `v3.10.0`, Alloy `v1.13.2`) — do not use `latest` tags. Grafana Alloy replaces both the deprecated Promtail (EOL March 2, 2026) and a standalone cAdvisor container, because its `prometheus.exporter.cadvisor` component is built-in on Linux/WSL2. The Node.js services add only two npm packages: `pino` and `pino-http`.

**Core technologies:**
- **Grafana Alloy `v1.13.2`:** Unified log collector and container metrics exporter — replaces the deprecated Promtail and eliminates a separate cAdvisor container; single container, single HCL config file
- **Grafana Loki `3.6.7`:** Log aggregation backend — lightweight index-only storage, Prometheus-style label model, native Grafana integration; monolithic mode with filesystem storage is correct for single-machine Docker Compose
- **Prometheus `v3.10.0`:** Container metrics time-series storage — standard cAdvisor target, PromQL query API, first-class Grafana datasource
- **Grafana `12.4.0`:** Visualization and dashboard host — provisioning-as-code via YAML/JSON mounts; use `grafana/grafana` image (not deprecated `grafana/grafana-oss` from v12.4.0 onward)
- **pino `^10.3.1` + pino-http `^11.0.0`:** Structured JSON logging for Node.js services — fastest Node.js logger, outputs NDJSON to stdout by default, compatible with Node 22

**What not to use:** `grafana/promtail` (EOL), `grafana/grafana-oss` (deprecated from 12.4.0), Loki Docker logging driver plugin (daemon deadlock risk), `pino-loki` npm transport (application-to-infrastructure coupling), OpenTelemetry Collector (redundant with Alloy), ELK stack (10x resource overhead).

### Expected Features

The research distinguishes sharply between features operators require on day one and features that appear desirable but are scope creep for a single-machine POC.

**Must have (table stakes — v1):**
- Structured JSON logging via pino in all Node.js services — prerequisite for all label-based filtering; without this Loki is just unstructured text search
- Grafana Alloy collecting Docker container stdout/stderr with service labels — zero per-service configuration
- Loki with persistent volume receiving and storing logs — the log store
- Prometheus + cAdvisor collecting container CPU/memory/restart metrics — answers "is this service healthy?"
- Grafana with provisioned datasources (Loki + Prometheus) and two pre-built dashboards — operators open Grafana, data is already there
- Log retention via Loki Compactor (30 days) — prevents unbounded disk growth

**Should have (v1.x — after core is validated):**
- Log-based alerting on error rates (Loki ruler + Alertmanager) — when alert destination is available
- Host-level metrics via Node Exporter — when host resource contention is observed
- Log-level distribution panel per service — 30-minute addition once pino is in place

**Defer to v2+:**
- Distributed tracing with Tempo — defer until inter-service latency is a diagnosed problem
- Kafka consumer lag metrics — defer; ~45 msg/sec is well within Kafka defaults
- Per-endpoint request latency histograms — defer until API serves external traffic with SLA targets

### Architecture Approach

The observability stack is architecturally isolated from the application pipeline via three clean layers: a collection layer (Alloy reading the Docker socket), a storage layer (Loki and Prometheus with named volumes), and a visualization layer (Grafana with provisioned config). All observability configuration lives under a new `observability/` directory. Application containers need no changes other than structured logging — they write to stdout as before, and Alloy tails the Docker daemon log files. The stack is togglable without touching application service definitions.

**Major components:**
1. **Grafana Alloy** — Discovers all containers via Docker socket, collects stdout/stderr log streams, exposes cAdvisor container metrics, remote-writes metrics to Prometheus, pushes logs to Loki; port 12345 (Alloy UI for target inspection)
2. **Loki (monolithic mode)** — Receives log push from Alloy, indexes by label set, stores chunks on filesystem, serves LogQL queries; port 3100; requires 24h index period for retention to function
3. **Prometheus** — Receives remote-write from Alloy, stores TSDB on filesystem volume, serves PromQL queries; port 9090; requires `--web.enable-remote-write-receiver` flag
4. **Grafana** — Auto-provisions Loki and Prometheus datasources from YAML at startup, loads dashboard JSON from provisioning directory, exposes UI at port 3000 (only port exposed to host)

**Recommended file structure:**
```
observability/
  alloy/config.alloy
  loki/loki-config.yaml
  prometheus/prometheus.yml
  grafana/provisioning/
    datasources/datasources.yaml
    dashboards/dashboards.yaml
    dashboards/logs.json
    dashboards/containers.json
```

**Build order:** Loki + Prometheus (no dependencies) → Alloy (depends on storage healthy) → Grafana (depends on storage started). Verify each layer before adding the next.

### Critical Pitfalls

Ten pitfalls were identified. The five most dangerous (HIGH recovery cost or silent failure):

1. **Loki Docker logging driver instead of Alloy** — Loki outage blocks ALL container startups; use `loki.source.docker` in Alloy instead; collection path must be decoupled from application startup
2. **Promtail instead of Alloy** — Promtail reached End-of-Life March 2, 2026; any new deployment on Promtail is on an abandoned component; always use `grafana/alloy`
3. **High-cardinality Loki labels** — Extracting OPC UA fields like `node_id` (`ns=1;s=machine-001.temperature`) as Loki stream labels creates thousands of streams immediately (90 sensors x label combinations); causes index explosion and OOM; keep labels to `service`, `level`, `env` only; filter high-cardinality values at query time with `| json`
4. **Missing Loki retention configuration** — `retention_enabled` is `false` by default; `retention_period` alone does nothing without enabling the compactor; both settings must be set together at initial deployment, not as a follow-up
5. **Datasource UID mismatch breaking provisioned dashboards** — Grafana auto-generates UIDs; dashboard JSON bakes them in; after `docker compose down -v` + restart, all panels show "Data source not found"; fix by setting explicit stable `uid:` strings in datasource YAML and referencing those in dashboard JSON

Additional notable pitfalls: Dapr sidecar containers using `network_mode: "service:..."` may be invisible to Alloy's Docker discovery (verify all containers appear at `localhost:12345`); cAdvisor default 1-second housekeeping interval will starve the 15+ container host (add `--docker_only=true --housekeeping_interval=10s`); init containers (`mongo-init`, `kafka-init`) are a known hard gap — Alloy does not collect logs from non-running containers (document, do not treat as bug).

## Implications for Roadmap

Based on combined research across all four files, the natural implementation order follows architectural dependencies. Each phase must be fully verified before the next begins — debugging across layers when two phases fail simultaneously is significantly harder.

### Phase 1: Structured Logging Foundation

**Rationale:** This is the prerequisite for everything else. Loki label extraction (`level`, `service`) only works on structured JSON fields. Adding pino first means the log pipeline is useful from the moment Alloy is wired up. Doing this after the stack is running is technically possible but operators get a degraded experience until it's done, creating pressure to skip it.

**Delivers:** All Node.js services (`api`, `opcua-gateway`, `consumer`, `rule-engine`) emit structured JSON logs to stdout with `level`, `time`, `service`, and `msg` fields.

**Addresses:** Table-stakes features: log-level filtering, structured log browsing in Loki, service-level isolation.

**Avoids:** Pitfall 6 (unstructured logs), Pitfall 4 (high-cardinality labels — establish the label schema before writing Alloy config).

**No research-phase needed:** pino is a well-documented, stable library with straightforward Express 5 integration.

### Phase 2: Infrastructure Setup (Loki + Prometheus + Alloy)

**Rationale:** Deploy the storage backends first (they have no dependencies on each other), then Alloy. This matches the architectural build order. Retention and cAdvisor resource limits must be configured at this phase — both are expensive to add retroactively.

**Delivers:** All container logs flowing to Loki; container CPU/memory/restart metrics in Prometheus; Alloy UI at port 12345 for target inspection.

**Uses:** Loki `3.6.7` (monolithic mode, 30-day retention), Prometheus `v3.10.0` (remote-write receiver enabled), Alloy `v1.13.2` (HCL config with `loki.source.docker` + `prometheus.exporter.cadvisor`).

**Avoids:** Pitfall 1 (Loki driver), Pitfall 2 (Promtail), Pitfall 5 (missing retention), Pitfall 8 (cAdvisor overhead — add resource flags from the start).

**Validation gate:** Verify all Docker containers (including Dapr sidecars like `iiot-consumer-dapr`) appear in Alloy's discovered targets. Query `{container_name=~".*dapr.*"}` in Loki — must return results. Check `loki_ingester_streams_created_total` in Prometheus stays below 200 streams.

**Needs attention:** Dapr sidecar log visibility (Pitfall 3) — test immediately after Alloy is deployed.

### Phase 3: Grafana Dashboards and Provisioning

**Rationale:** Grafana requires storage backends to be running before datasources can be validated. Provisioning (datasources + dashboard JSON) must be designed before dashboard JSON is created — the stable datasource UID convention must be established first to avoid Pitfall 7.

**Delivers:** Grafana opens with zero manual setup; two pre-built dashboards (log explorer + container health) work on first launch; datasource UIDs are stable across `docker compose down -v` + restart cycles.

**Uses:** Grafana `12.4.0` (`grafana/grafana` image), provisioning YAML/JSON in `observability/grafana/provisioning/`, pre-built cAdvisor dashboard (Grafana ID 19908).

**Avoids:** Pitfall 7 (datasource UID mismatch — set explicit `uid: loki-iiot` and `uid: prometheus-iiot` in datasource YAML from the start), Pitfall 4 (UX pitfall of no pre-built dashboards).

**No research-phase needed:** Grafana provisioning is a documented, stable pattern with extensive official examples.

### Phase 4: Validation and Documentation

**Rationale:** Several pitfalls only manifest under specific conditions (container restart, `docker compose down -v`, Loki unavailability). Explicit validation of these scenarios before declaring done is required — the "looks done but isn't" checklist from PITFALLS.md documents exactly what to verify.

**Delivers:** Confirmed correct behavior for all 8 items on the "looks done but isn't" checklist; known gaps (init container log absence) documented in dashboard descriptions.

**Avoids:** Pitfall 9 (Alloy losing logs on container restart — test restart behavior and verify no gaps), Pitfall 10 (init container log gap — document rather than treat as bug).

**Validation steps from PITFALLS.md:**
- All Dapr sidecar containers visible in Alloy targets
- `compactor.retention_enabled: true` AND `limits_config.retention_period` both set
- `{service="consumer"} | json | level="error"` returns results (not just text search)
- `docker compose down -v && docker compose up -d` — all dashboard panels load
- Prometheus Targets page shows cAdvisor in state=UP
- No dashboard was created manually in the UI

### Phase Ordering Rationale

- **Structured logging before infrastructure:** Alloy's pipeline stage configuration (which JSON fields to extract as labels) depends on knowing the log schema. Defining schema after Alloy is deployed means rewriting the pipeline config.
- **Storage before collection:** Alloy needs Loki and Prometheus reachable to push/write. `depends_on` in compose enforces this, but deploying in order also makes debugging simpler.
- **Storage before visualization:** Grafana datasource validation requires the backends to respond. Provisioning YAML can be written first, but functional testing requires running storage.
- **Validation last, not skipped:** Container restart behavior, `down -v` portability, and init container log gaps are all non-obvious. An explicit validation phase prevents shipping a stack that appears functional but silently fails in common operational scenarios.

### Research Flags

Phases with standard patterns (no additional research needed):
- **Phase 1 (Structured logging):** pino is a mature library with abundant official documentation and straightforward Express 5 integration. Implementation is deterministic.
- **Phase 3 (Grafana provisioning):** Grafana provisioning via YAML/JSON is a stable, well-documented pattern. The exact file formats are specified in official Grafana docs with working examples.

Phases that need careful attention during implementation (not additional research, but implementation care):
- **Phase 2 (Infrastructure):** Dapr sidecar log visibility (Pitfall 3) is a known open Alloy issue that may require workaround relabeling rules. Verify immediately rather than assuming it works.
- **Phase 2 (Infrastructure):** Alloy HCL (River) syntax differs from YAML — the learning curve is real but documentation is sufficient. The Alloy config pattern from STACK.md and ARCHITECTURE.md is complete and ready to use.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | All versions verified against official GitHub releases as of 2026-03-04; EOL dates confirmed from official Grafana announcements |
| Features | HIGH | Feature priorities derived from official Grafana documentation on capabilities; MVP definition is conservative and achievable |
| Architecture | HIGH | Architecture patterns from official Grafana Alloy and Loki documentation; configuration examples verified against official reference docs |
| Pitfalls | HIGH | Critical pitfalls sourced from official Grafana GitHub issues, official docs warnings, and verified community post-mortems; multiple independent sources for each |

**Overall confidence:** HIGH

### Gaps to Address

- **Dapr sidecar log collection (Pitfall 3):** This is a known open Alloy issue (#1014) with no guaranteed fix. The resolution depends on the specific Docker network configuration used. Plan for a workaround relabeling step; do not assume it works without verification. If Dapr sidecar logs prove unattainable via Docker socket discovery, `docker logs` remains the fallback for sidecar debugging.
- **Alloy positions file durability on container restart (Pitfall 9):** The behavior (gaps vs duplicates) depends on Alloy version and restart timing. Configure `refresh_interval = "5s"` and a persistent volume for Alloy positions; accept residual gaps as a known limitation of the current implementation rather than a bug to fix.
- **Init container log coverage (Pitfall 10):** `mongo-init`, `kafka-init`, and `rule-engine-seed` logs will not appear in Loki — this is a hard architectural limitation of `loki.source.docker`. Document this scope boundary in dashboard descriptions; use `docker logs` as the investigation tool for init failures.

## Sources

### Primary (HIGH confidence)
- Grafana Alloy official docs — `loki.source.docker`, `prometheus.exporter.cadvisor`, Docker monitoring guide, Promtail migration
- Grafana Loki official docs — installation, log retention, label best practices, cardinality guide, Docker driver limitations
- Grafana official docs — provisioning (datasources, dashboards), Docker image changelog (grafana-oss deprecation)
- Prometheus official docs — cAdvisor integration guide, remote-write receiver
- GitHub releases — Loki v3.6.7, Grafana v12.4.0, Prometheus v3.10.0, Alloy v1.13.2, cAdvisor v0.56.2 (all confirmed 2026-02-23 to 2026-02-25)
- Grafana Alloy GitHub Issues #278, #691, #1014, #3408 — known limitations for container restart and sidecar log collection
- Grafana Community — Promtail EOL confirmation, dashboard provisioning UID conflicts

### Secondary (MEDIUM confidence)
- Community blog posts (kycha-blog.org, dev.to, susi.dev) — practical Docker Compose Alloy + Loki configuration examples, consistent with official docs
- elest.io migration guide — Promtail to Alloy migration walkthrough
- oneuptime.com — Loki Docker Compose setup and retention strategies (2026)

### Tertiary (LOW confidence — informational only)
- IoT observability anti-patterns article (medium.com) — general patterns, not IIoT-specific; used for feature prioritization context only

---
*Research completed: 2026-03-04*
*Ready for roadmap: yes*
