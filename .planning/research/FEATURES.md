# Feature Research

**Domain:** Docker Compose observability — centralized logging, container metrics, and dashboarding for an IIoT event-driven pipeline
**Researched:** 2026-03-04
**Confidence:** HIGH (Loki/Grafana/Prometheus ecosystem is well-documented with recent official sources)

## Feature Landscape

### Table Stakes (Users Expect These)

Features operators assume exist. Missing these means the observability layer is not useful — operators still have to SSH into containers to diagnose issues.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Centralized log collection from all containers | Without this, operators SSH per-container — defeats the purpose | LOW | Grafana Alloy scrapes Docker container stdout/stderr via Docker socket; single agent for all containers |
| Service-level log filtering (by container name / service) | Operators need to isolate one service (e.g., rule-engine) when debugging | LOW | Alloy attaches `container_name` and `service_name` labels automatically; LogQL filters by label |
| Log-level filtering (ERROR, WARN, INFO) | Operators triage by severity first; full log streams are unreadable | MEDIUM | Requires structured JSON logging (pino) in each service so Loki can extract a `level` label |
| Structured JSON logging from all Node.js services | Loki label extraction only works on structured fields; unstructured `console.log` forces full-text search | MEDIUM | Replace `console.log` with pino in each service; pino outputs JSON to stdout by default |
| Grafana UI for log browsing and search | Log aggregation without a UI is just storage; operators need to query without CLI | LOW | Grafana's Explore view with Loki data source; LogQL is accessible to non-engineers |
| Container health metrics (CPU, memory, restart counts) | Operators need to know if a container is OOM-killed or restarting in a loop | LOW | cAdvisor exposes these via Prometheus; standard Docker Compose setup |
| Pre-built dashboards (logs overview + container health) | A blank Grafana is useless; dashboards must exist on first launch | MEDIUM | Grafana provisioning via YAML mounts dashboards as code; no manual click-to-configure |
| Persistent volumes for Loki and Grafana | Without persistence, all historical logs and dashboards vanish on restart | LOW | Named Docker volumes in compose; critical for any non-demo setup |
| Log retention policy | Unbounded storage growth crashes the host eventually | LOW | Loki Compactor with `retention_enabled: true`; 30 days is a sensible default for this POC |
| Grafana datasource provisioning (no manual setup) | Operators expect to open Grafana and see data, not configure datasources | LOW | Mount `provisioning/datasources/` YAML into Grafana container at startup |

### Differentiators (Competitive Advantage)

Features that go beyond baseline. Not expected on day one, but meaningfully improve operator experience once the core works.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Log-based alerting on error rates | Operators get paged on elevated error rates without watching dashboards | MEDIUM | Loki ruler evaluates LogQL; Alertmanager routes notifications; requires rules directory and Alertmanager service |
| Host-level metrics (CPU, memory, disk) via Node Exporter | Container metrics show per-service usage; host metrics show whether the machine itself is the bottleneck | LOW | Add `prom/node-exporter` with `network_mode: host` and host filesystem mounts; complements cAdvisor |
| Correlation between logs and metrics in Grafana | Jump from a metric spike directly to the logs at that timestamp | MEDIUM | Grafana derived fields in Loki datasource linking to Prometheus time ranges; reduces diagnosis time |
| Log-level distribution panel (errors over time per service) | Visualizes pipeline health at a glance without reading raw logs | LOW | Single LogQL metric query `sum by (service) (rate({...} |= "ERROR" [5m]))`; low effort, high value |
| Grafana dashboard auto-reload on config change | Changes to provisioned dashboard JSON take effect without restarting Grafana | LOW | `updateIntervalSeconds` in dashboard provider YAML; useful during setup/iteration |
| Loki log volume panel (ingestion rate per service) | Identifies which service is producing abnormal log volumes (e.g., OPC UA gateway spam) | LOW | LogQL `sum by (service_name) (rate({job="docker"} [5m]))`; diagnostic value for IIoT pipelines |

### Anti-Features (Commonly Requested, Often Problematic)

Features that seem natural to add but create complexity disproportionate to value, given the project scope (single-machine Docker Compose POC).

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Distributed tracing (OpenTelemetry / Tempo) | "The full observability pillar" narrative — logs + metrics + traces together | Requires instrumentation in every service, adds Tempo container, agent configuration, and trace ID propagation across Dapr pub/sub boundaries — a multi-week effort that adds no diagnostic value until the pipeline has measurable latency problems | Log correlation by timestamp + service label in Grafana is sufficient for this pipeline scale |
| Kafka consumer lag metrics (Kafka exporter) | Operators want to know if the pipeline is falling behind | Adds another exporter service, Kafka JMX configuration, and specialized dashboards — scope creep beyond the observability milestone | Rule-engine and consumer log structured events with processing timestamps; lag is visible from log volume trends |
| Application-level request latency (per-endpoint Prometheus histograms) | "Production-grade" usually includes APM metrics | Requires code changes to every API route, adds histogram cardinality risk in Prometheus, and is not actionable until traffic patterns are understood | Error rate alerting via Loki catches the symptoms (failures) without the instrumentation overhead |
| OpenTelemetry Collector as central router | Alloy/Promtail alternatives suggest OTEL Collector as a single unified agent | Adds another abstraction layer and OTLP configuration on top of a stack that already has Alloy doing the same job; two agents collecting from Docker is redundant and wastes resources | Use Grafana Alloy as the single collection agent — it is Grafana Labs' distribution of the OTel Collector and handles logs + metrics without a separate OTEL Collector |
| Multi-tenant Loki | "Production Loki uses tenants" | Adds `X-Scope-OrgID` headers everywhere, changes Loki configuration mode, and provides no value with a single team and single environment | Single-tenant (no auth) Loki is correct for this use case |
| Promtail (instead of Grafana Alloy) | Legacy tutorials and documentation still use Promtail | Promtail hit End of Life on 2026-02-28. Using it means starting on a deprecated agent with no future updates | Use Grafana Alloy — it is the direct successor, supports the same Docker log scraping, and is actively maintained |

## Feature Dependencies

```
Structured JSON logging (pino in each service)
    └──required by──> Loki label extraction (level, service fields)
                          └──required by──> Log-level filtering in Grafana
                          └──required by──> Log-based alerting on error rates

Grafana Alloy (log collector)
    └──required by──> Centralized log collection
                          └──required by──> All Grafana log views

Loki (log storage)
    └──required by──> Grafana log datasource
    └──required by──> Log-based alerting (Loki ruler)

Prometheus (metrics storage)
    └──required by──> Container health dashboard
    └──required by──> Host metrics dashboard
    └──required by──> Metric-based alerting

cAdvisor
    └──required by──> Container CPU/memory/restart metrics in Prometheus

Grafana datasource provisioning (YAML)
    └──required by──> Pre-built dashboards working on first launch
    └──required by──> Dashboards as code (no manual click-through)

Persistent volumes
    └──required by──> Log retention surviving restarts
    └──required by──> Dashboard changes surviving Grafana restarts

Log retention policy (Loki Compactor)
    └──requires──> Loki persistent volume (Compactor needs disk access)

Alertmanager
    └──required by──> Log-based alerting notifications (email/webhook/Slack)
    └──required by──> Prometheus alerting notifications

Node Exporter ──enhances──> Container metrics (adds host-level context cAdvisor lacks)

Log-level distribution panel ──enhances──> Log browsing (operators see trends before drilling into raw lines)
```

### Dependency Notes

- **Structured JSON logging requires pino in every service:** Alloy can collect unstructured stdout, but without a `level` field, filtering by severity in Loki is impossible. This is the foundational prerequisite that must be done before the Loki stack is useful.
- **Dashboard provisioning requires both datasource provisioning and dashboard JSON files:** Grafana reads datasource YAML at startup, then reads dashboard JSON from the provider directory. Both must be mounted before first launch.
- **Log retention requires Loki Compactor:** By default `compactor.retention-enabled` is false and logs accumulate indefinitely. Compactor must be enabled and pointed at the same storage path.
- **Alertmanager is only needed if alert routing (email/Slack/webhook) is required:** Loki ruler can evaluate rules without Alertmanager; Alertmanager only adds notification delivery. For this milestone, alerting can be deferred unless a notification channel is available.
- **Node Exporter conflicts with containerized network mode:** It requires `network_mode: host` and host filesystem volume mounts (`/:/host:ro,rslave`), which is different from the rest of the stack. It should be added as a separate, clearly-commented service.

## MVP Definition

### Launch With (v1)

Minimum viable observability — what's needed for operators to stop SSH-ing into containers.

- [ ] Structured JSON logging via pino in all Node.js services — prerequisite for everything else; without this Loki is just a full-text search on console noise
- [ ] Grafana Alloy collecting Docker container stdout/stderr with service labels — single agent, no per-service configuration
- [ ] Loki receiving and storing logs with persistent volume — the log store
- [ ] Prometheus + cAdvisor collecting container CPU/memory/restart metrics — answers "is the service healthy?"
- [ ] Grafana with provisioned datasources (Loki + Prometheus) and two dashboards — log explorer and container health — operators open Grafana, data is already there
- [ ] Log retention policy set to 30 days via Loki Compactor — prevents unbounded growth

### Add After Validation (v1.x)

Features to add once the core stack is running and operators are actively using it.

- [ ] Log-based alerting on error rates (Loki ruler + Alertmanager) — add when an alert destination (Slack/email) is available and false-positive rate is understood from real usage
- [ ] Host-level metrics via Node Exporter — add when host resource contention is observed (i.e., containers starving each other)
- [ ] Log-level distribution panel per service — add when operators ask "which service is most noisy?" (takes 30 minutes once pino is in place)

### Future Consideration (v2+)

Features to defer until this is no longer a single-machine POC.

- [ ] Distributed tracing with Tempo — defer until inter-service latency becomes a diagnosed problem, not a hypothetical one
- [ ] Kafka consumer lag metrics — defer until pipeline scale requires it (30 machines x 3 sensors at 2s intervals is ~45 msg/s, well within Kafka defaults)
- [ ] Application-level request latency histograms — defer until the API serves external traffic and SLA targets are defined

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Structured JSON logging (pino) | HIGH | MEDIUM | P1 |
| Grafana Alloy log collection | HIGH | LOW | P1 |
| Loki log storage + persistence | HIGH | LOW | P1 |
| Grafana log datasource + Explore | HIGH | LOW | P1 |
| Prometheus + cAdvisor container metrics | HIGH | LOW | P1 |
| Pre-built dashboards (provisioned) | HIGH | MEDIUM | P1 |
| Log retention policy (Compactor) | MEDIUM | LOW | P1 |
| Log-level filtering by service | HIGH | LOW | P1 — falls out of structured logging for free |
| Log-based alerting (Loki ruler) | MEDIUM | MEDIUM | P2 |
| Node Exporter host metrics | MEDIUM | LOW | P2 |
| Log-level distribution panel | MEDIUM | LOW | P2 |
| Correlation logs-to-metrics in Grafana | MEDIUM | MEDIUM | P2 |
| Distributed tracing (Tempo) | LOW | HIGH | P3 |
| Kafka lag metrics | LOW | HIGH | P3 |
| Per-endpoint APM metrics | LOW | HIGH | P3 |

**Priority key:**
- P1: Must have for launch — observability layer not functional without it
- P2: Should have — add in second iteration once P1 is stable
- P3: Nice to have — deferred to v2+ or a separate milestone

## Approach vs. Common Alternatives

| Feature | This Project's Approach | Common Alternative | Why This Approach |
|---------|------------------------|-------------------|-------------------|
| Log collection agent | Grafana Alloy | Promtail | Promtail EOL 2026-02-28; Alloy is direct successor, actively maintained |
| Log storage | Loki (single binary mode) | Loki (distributed + MinIO) | Distributed mode is for multi-node deployments; single binary fits single-machine Docker Compose |
| Structured logging library | pino | winston | pino is 5-8x faster than winston, writes JSON by default, has first-class Loki transport support |
| Dashboard delivery | Grafana provisioning (YAML + JSON) | Manual click-through | Provisioning means dashboards are reproducible and survive `docker compose down` |
| Container metrics | cAdvisor | Docker stats API | cAdvisor exposes Prometheus-native metrics; Docker stats requires a custom exporter |

## Sources

- [Grafana Alloy replacing Promtail announcement and timeline](https://grafana.com/blog/grafana-loki-3-4-standardized-storage-config-sizing-guidance-and-promtail-merging-into-alloy/)
- [Grafana community: Docker Promtail or Alloy?](https://community.grafana.com/t/docker-promtail-or-alloy/147833)
- [Promtail EOL migration guide](https://blog.elest.io/promtail-is-dead-how-to-migrate-your-log-pipeline-to-grafana-alloy-before-it-breaks/)
- [Loki log retention documentation](https://grafana.com/docs/loki/latest/operations/storage/retention/)
- [Grafana dashboard and datasource provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/)
- [Prometheus cAdvisor guide](https://prometheus.io/docs/guides/cadvisor/)
- [Node Exporter host metrics with Docker Compose](https://grafana.com/docs/grafana-cloud/send-data/metrics/metrics-prometheus/prometheus-config-examples/docker-compose-linux/)
- [Loki alerting and recording rules](https://grafana.com/docs/loki/latest/alert/)
- [Docker Compose observability stack with Loki (2026-02-06)](https://oneuptime.com/blog/post/2026-02-06-docker-compose-observability-stack/view)
- [pino-loki transport for direct Loki ingestion](https://github.com/Julien-R44/pino-loki)
- [IoT observability anti-patterns](https://medium.com/@jfalameda/observability-for-iot-devices-what-cloud-engineers-consistently-miss-1a36d24fdec2)
- [Loki retention strategies](https://oneuptime.com/blog/post/2026-01-30-loki-retention-strategies/view)

---
*Feature research for: Docker Compose observability for IIoT event-driven pipeline*
*Researched: 2026-03-04*
