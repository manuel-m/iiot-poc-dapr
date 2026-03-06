# Pitfalls Research

**Domain:** Docker Compose observability stack — Loki + Grafana Alloy + Prometheus + cAdvisor added to an existing IIoT pipeline
**Researched:** 2026-03-04
**Confidence:** HIGH (multiple official sources + community post-mortems verified)

---

## Critical Pitfalls

### Pitfall 1: Using the Deprecated Loki Docker Logging Driver Instead of Alloy

**What goes wrong:**
The Loki Docker logging driver is added to all services via `logging:` blocks in `docker-compose.yaml`. If Loki is down at container startup, those containers cannot start at all — the logging driver is a hard dependency. Additionally, if Loki becomes unavailable, log entries are silently dropped once the driver's retry buffer overflows.

**Why it happens:**
The Docker logging driver approach is prominently featured in older tutorials and appears deceptively simple. Developers see `driver: loki` and `url: http://loki:3100/loki/api/v1/push` as a minimal config and stop there. The critical failure mode (Loki = blocker for all services) is not obvious until Loki crashes in production.

**How to avoid:**
Use Grafana Alloy (the current replacement for Promtail) as a sidecar log collector. Alloy reads logs from the Docker socket independently of each service. Services write to stdout, Alloy tails the Docker daemon's log files, and Loki being down does not prevent container startup. The collection path is: `service stdout → Docker daemon log files → Alloy reads /var/run/docker.sock → Loki`.

**Warning signs:**
- `docker-compose.yaml` contains `logging: driver: loki` on any service definition
- Service startup fails with "connection refused" when Loki is not yet healthy
- Log lines disappear silently during Loki restarts

**Phase to address:**
Infrastructure setup phase (when adding Loki + Alloy containers). Never couple service startup to log collection.

---

### Pitfall 2: Promtail Instead of Grafana Alloy

**What goes wrong:**
Promtail is configured as the log collector because most blog posts and tutorials from 2020–2024 use it. Promtail reached End-of-Life on March 2, 2026 — it no longer receives security patches or bug fixes. Any new setup using Promtail is building on an abandoned component from day one.

**Why it happens:**
The search index is still full of Promtail tutorials. Developers copy a working config without checking the deprecation status. The Grafana docs still show Promtail examples in many places.

**How to avoid:**
Use Grafana Alloy (`grafana/alloy`) as the log collector. Alloy is the official successor to Promtail and handles logs, metrics, and traces. The configuration syntax differs (River/Alloy config language vs YAML) but Alloy ships a built-in converter: `alloy convert --source-format=promtail --output=/etc/alloy/config.alloy /etc/promtail/config.yml`. Start with Alloy from the beginning rather than planning a migration.

**Warning signs:**
- `docker-compose.yaml` references `grafana/promtail` image
- Config files use Promtail YAML pipeline syntax
- Any tutorial predating 2025 that uses Promtail

**Phase to address:**
Infrastructure setup phase — choose Alloy, not Promtail, before writing any configuration.

---

### Pitfall 3: Alloy Cannot See Dapr Sidecar Logs Due to `network_mode: "service:..."`

**What goes wrong:**
This project uses the Dapr sidecar pattern with `network_mode: "service:consumer"` (and similar for `api`, `rule-engine`, `opcua-gateway`). Containers using `network_mode: "service:X"` share the network namespace of another container — they do not have their own Docker network entry. Alloy's `loki.source.docker` component discovers containers via the Docker API, but sidecars in shared-network mode may not appear as independent scrape targets. Their logs may be invisible to Alloy's container discovery.

**Why it happens:**
The Docker socket discovery mechanism enumerates containers by their network endpoints. Containers using `network_mode: "service:..."` inherit the parent's network stack and do not have a distinct entry in the Docker network table. Alloy may only see the parent container (`iiot-consumer`) and miss `iiot-consumer-dapr`.

**How to avoid:**
Verify all Dapr sidecar containers appear in Alloy's discovered targets after setup. Use `curl http://localhost:12345/metrics` inside Alloy's UI (accessible at port 12345) to inspect discovered targets. If a sidecar is missing, add a `relabel_rules` in Alloy config to pull logs by container name directly, or mount `/var/log/` from the host and configure `loki.source.file` for sidecars. Alternatively, use `docker logs iiot-consumer-dapr` as a health check to confirm the container is visible to Docker.

**Warning signs:**
- Alloy reports fewer targets than the number of Docker services
- `iiot-consumer-dapr`, `iiot-api-dapr`, etc. missing from Loki label browser
- Log queries for `container_name="iiot-consumer-dapr"` return no results

**Phase to address:**
Log collection integration phase — validate target discovery for every container including sidecars before marking the phase complete.

---

### Pitfall 4: High Label Cardinality Kills Loki Performance

**What goes wrong:**
Labels that have many unique values (node_id, sensor_id, OPC UA node strings like `ns=1;s=machine-001.temperature`) are extracted from log lines and added as Loki stream labels. This creates thousands of unique log streams. Loki builds a huge index and flushes thousands of tiny chunks, causing severe query slowdowns and high memory usage.

**Why it happens:**
Developers coming from Prometheus think "more labels = more filtering power." In Prometheus, high cardinality is expensive but manageable. In Loki it is catastrophic — each unique label combination is a separate stream with its own chunk. The IIoT pipeline logs contain 30 machines × 3 sensors = 90 unique node IDs, which sounds small but combined with other labels multiplies rapidly.

**How to avoid:**
Keep Loki stream labels to 5–10 static, low-cardinality values: `service` (e.g., `consumer`, `rule-engine`), `level` (info, warn, error), `env` (poc). Do NOT extract `node_id`, `machine_id`, `sensor_id`, or OPC UA node strings as labels. Put high-cardinality values into structured metadata (Loki 2.9+) or keep them inside the log line and query with `| json | filter` in LogQL. Grafana recommends a maximum of 10–15 labels total with values in the tens, not hundreds.

**Warning signs:**
- Alloy config contains `node_id`, `sensor`, or any field from OPC UA data as a label
- Loki `cardinality limit exceeded` errors in Alloy logs
- LogQL queries take more than 5–10 seconds on a single-machine deployment

**Phase to address:**
Logging pipeline configuration phase — define the label schema before writing any Alloy config. Enforce as a review checklist item.

---

### Pitfall 5: Loki Fills Disk Silently Because Retention Is Disabled by Default

**What goes wrong:**
Loki stores all logs indefinitely by default. `retention_enabled` in the compactor is `false` unless explicitly set. On a single-machine IIoT deployment running at 2-second sensor intervals across 90 sensors, log volume accumulates quickly. Disk fills, Loki starts failing ingestion, and all downstream log collection breaks.

**Why it happens:**
The default Loki configuration is designed to "just work" for evaluation. Retention requires configuring the compactor separately, and `retention_period` must also be set. The two settings are independent — setting `retention_period: 7d` without `retention_enabled: true` does nothing. This is a documentation gotcha: many tutorials set one but not both.

**How to avoid:**
In `loki-config.yaml`, configure both settings together:
```yaml
compactor:
  working_directory: /loki/compactor
  delete_request_store: filesystem
  retention_enabled: true
  retention_delete_delay: 2h

limits_config:
  retention_period: 30d
```
Also ensure the compactor's `working_directory` is on a persistent volume. Additionally, set `schema_config` with `period: 24h` — retention only works when the index period is exactly 24h. Mount a named volume for `/loki/` data and monitor disk usage.

**Warning signs:**
- `loki-config.yaml` has no `compactor` block or `retention_enabled` is absent
- Loki data volume grows without bound over days
- Ingestion errors start appearing after the host disk reaches ~80% capacity

**Phase to address:**
Infrastructure setup phase — configure retention at the same time Loki is first deployed, not as a follow-up.

---

### Pitfall 6: Unstructured Logs Make Loki Useless for Filtering

**What goes wrong:**
Services currently use `console.log` with unstructured text. When these logs reach Loki, every line is an opaque string. Filtering by level (error vs info), by machine ID, or by Dapr component requires regex against free-form text — slow, brittle, and incomplete. Dashboards cannot show error-rate panels or level-filtered views.

**Why it happens:**
Adding structured logging feels like a separate concern from "just getting logs into Loki." Teams defer it, get logs flowing, declare success, and never return. The result is logs technically present in Loki but not actionable.

**How to avoid:**
Add `pino` (or `winston`) to all Node.js services before wiring up Alloy. Pino outputs newline-delimited JSON to stdout by default — Docker captures this, Alloy reads it, and Loki's pipeline can extract `level`, `service`, `msg`, and any structured field using the `json` stage. Minimum required fields: `level`, `time` (ISO8601), `service` (app name), `msg`. Example Alloy pipeline stage:
```
stage.json { expressions = { level = "level", service = "service" } }
stage.labels { values = { level = "", } }
```
Do not add `node_id` or `sensor_id` as labels (see Pitfall 4) — keep them in the log body for `| json` filtering.

**Warning signs:**
- Any service still uses `console.log` after the logging phase
- Loki queries cannot filter by `level="error"` — they fall back to `|= "ERROR"` text search
- No `level` label visible in Grafana's label browser for application logs

**Phase to address:**
Structured logging phase — must complete before log collection phase, as the pipeline configuration depends on knowing the log schema.

---

### Pitfall 7: Grafana Datasource UID Mismatch Breaks Provisioned Dashboards

**What goes wrong:**
Dashboard JSON files are created on one machine, exported, and committed. They contain hardcoded datasource UIDs specific to that Grafana instance. When the stack is deployed on another machine (or after `docker compose down -v`), Grafana assigns different UIDs to datasources, and every panel in every dashboard shows "Data source not found."

**Why it happens:**
Grafana auto-generates UIDs for datasources on first provisioning. Dashboard JSON references these UIDs. The two provisioning systems (datasources and dashboards) are independent — Grafana does not automatically update dashboard references when datasource UIDs change.

**How to avoid:**
Set explicit, stable UIDs in the datasource provisioning YAML:
```yaml
# grafana/provisioning/datasources/loki.yaml
datasources:
  - name: Loki
    uid: loki-iiot
    type: loki
    url: http://loki:3100
```
Use the same literal UID string in all dashboard JSON files:
```json
"datasource": { "type": "loki", "uid": "loki-iiot" }
```
This makes dashboards portable across any instance of the stack. Never copy dashboards exported from a running Grafana instance without stripping auto-generated UIDs first.

**Warning signs:**
- `grafana/provisioning/datasources/*.yaml` has no `uid:` field
- Dashboard JSON contains a long UUID-format string as the datasource UID
- Panels show "Data source not found" after `docker compose down -v` + restart

**Phase to address:**
Dashboard provisioning phase — establish the UID convention in the datasource config before creating any dashboard JSON.

---

### Pitfall 8: cAdvisor Resource Overhead on a Loaded Host

**What goes wrong:**
cAdvisor is added to collect container CPU/memory metrics. In its default configuration, cAdvisor scrapes all cgroups (not just Docker containers) and runs housekeeping at high frequency. On a machine already running 15+ containers (OPC UA server, gateway, consumer, rule-engine, API, Kafka, InfluxDB, MongoDB, Dapr sidecars, Loki, Alloy, Prometheus, Grafana, cAdvisor itself), cAdvisor can consume more CPU than the containers it monitors.

**Why it happens:**
The default `housekeeping_interval` is 1 second and the default scope includes system-level cgroups beyond Docker. On a developer machine or single-node IIoT host, this is an unexpected resource drain that manifests as elevated CPU across all containers.

**How to avoid:**
Add the following flags to the cAdvisor container command:
```yaml
command:
  - '--docker_only=true'
  - '--housekeeping_interval=10s'
  - '--disable_metrics=disk,diskIO,network,tcp,udp,advtcp,sched,hugetlb,referenced_memory,resctrl,cpuLoad'
```
`docker_only=true` restricts monitoring to Docker containers only. `housekeeping_interval=10s` reduces scrape frequency. Disable metrics irrelevant to this project (network topology is not the concern; CPU and memory restart counts are). The alternative image `zcube/cadvisor` (an unofficial build) is sometimes used on ARM or resource-constrained hosts but adds a maintenance dependency.

**Warning signs:**
- `docker stats` shows cAdvisor consuming >5% CPU continuously on an idle stack
- Prometheus scrape duration for cAdvisor target exceeds 2–3 seconds
- Other containers show elevated latency shortly after cAdvisor starts

**Phase to address:**
Infrastructure setup phase — configure cAdvisor resource limits at the same time it is added to the compose file.

---

### Pitfall 9: Alloy Loses Logs from Containers Restarted by Docker

**What goes wrong:**
When a container restarts (e.g., `opcua-gateway` reconnecting after OPC UA server failure), Alloy's `loki.source.docker` component loses its log cursor for that container. Depending on the Alloy version and configuration, it may either skip logs from the restart gap or re-send all logs from the beginning of the container's life, producing duplicate entries in Loki.

**Why it happens:**
Alloy tracks its position in each container's log stream via a positions file. On container restart, Docker assigns a new log file. Alloy may not immediately detect the new file (particularly if the container restarts faster than Alloy's polling interval), causing a gap. This is a known open issue in the Alloy GitHub tracker (issues #278, #691).

**How to avoid:**
Configure Alloy's positions file on a persistent volume so cursor state survives Alloy restarts:
```yaml
volumes:
  - alloy-positions:/var/lib/alloy
```
Set `loki.source.docker` polling aggressively: `refresh_interval = "5s"`. Accept that some duplication or gaps are possible during container restarts — this is a known limitation in the current Alloy Docker source implementation. For critical log continuity, write logs to a file (not just stdout) and use `loki.source.file` as a backup, though this adds complexity.

**Warning signs:**
- Logs from `iiot-opcua-gateway` have gaps exactly aligned with service restart timestamps
- Duplicate log entries appear in Loki after `docker compose restart` of any service
- Alloy positions file is stored in an ephemeral container layer (no volume)

**Phase to address:**
Log collection integration phase — verify restart behavior during testing before declaring the phase done.

---

### Pitfall 10: Alloy Cannot Read Logs from Short-Lived Init Containers

**What goes wrong:**
`mongo-init`, `kafka-init`, and `rule-engine-seed` are one-shot containers that run and exit. Alloy's `loki.source.docker` only collects logs from containers in the `running` state. By the time Alloy starts (or after it starts), these containers are already exited — their logs are never forwarded to Loki.

**Why it happens:**
This is a documented limitation of `loki.source.docker`: it will not start collecting logs from containers not in the `running` state (Alloy issue #3408). There is no built-in backfill of exited container logs.

**How to avoid:**
Accept this limitation for diagnostic/init containers. If init container logs are important (e.g., replica set init failures), use `docker logs iiot-mongo-init` as the investigation tool rather than Grafana. Document this scope boundary explicitly in the dashboard. If absolutely required, switch the init containers to use `loki.source.file` with a bind-mounted log file — high complexity for marginal benefit in a POC.

**Warning signs:**
- Expecting to see `iiot-mongo-init` or `iiot-kafka-init` logs in Grafana and finding nothing
- Assuming Loki has full coverage of all Docker Compose service logs

**Phase to address:**
Dashboard/validation phase — document the known gap in the Grafana dashboard description rather than treating it as a bug.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Hardcode Grafana admin password in compose env | No secrets management needed | Credentials in git, security exposure | Never — use `.env` file excluded from git |
| Skip structured logging, use regex in Alloy pipeline | Faster initial setup | Brittle parsers break on log format changes | Never — add pino first |
| Use `latest` image tags for Loki, Alloy, Grafana | Always gets newest features | Undiscoverable breaking changes on `docker compose pull` | Never — pin versions |
| Skip Loki retention config | Works immediately | Disk fills; emergency debugging during production issues | Never — add retention at setup time |
| Use Loki Docker logging driver instead of Alloy | Simpler config | Loki outage = all containers fail to start | Never for this project |
| Skip cAdvisor resource flags | Works out of the box | cAdvisor eats CPU from IIoT services | Never on single-machine host |

---

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| Alloy → Loki | Using `localhost` in Alloy's `loki.write` URL | Use Docker service name: `http://loki:3100` |
| Grafana → Loki | Using `localhost:3100` as datasource URL | Use `http://loki:3100` — Grafana proxies from inside Docker network |
| Grafana → Prometheus | Using `localhost:9090` | Use `http://prometheus:9090` |
| Alloy → Docker socket | Forgetting to mount `/var/run/docker.sock` | Mount read-only: `-v /var/run/docker.sock:/var/run/docker.sock:ro` |
| Prometheus → cAdvisor | Scraping `localhost:8080` | Scrape `http://cadvisor:8080` from within Prometheus container |
| Dapr sidecar logs | Assuming `network_mode: service:X` containers appear in Alloy targets | Verify explicitly; may need manual relabeling rules |
| Grafana dashboard UID | Copying exported JSON to provisioning folder | Strip or canonicalize datasource UIDs before committing |

---

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| High-cardinality Loki labels (node_id, sensor_id) | Queries take 10+ seconds; Loki memory spikes | Keep labels static and low-cardinality; use LogQL `\| json` for field filtering | From day 1 — 90 sensor streams × 3 labels = thousands of streams immediately |
| cAdvisor default housekeeping (1s interval, all cgroups) | cAdvisor >5% CPU, IIoT services lag | `--docker_only=true --housekeeping_interval=10s` | Immediately on a host with 15+ containers |
| Prometheus storing all metrics forever | Disk fills; query latency grows | Set `--storage.tsdb.retention.time=30d` in Prometheus command | After ~2–4 weeks of continuous operation |
| Alloy processing JSON extraction for every log line without field filtering | Alloy CPU spikes when log volume is high (90 sensors × 0.5Hz) | Only extract fields that become labels; leave others for query-time extraction | At sustained 45 msg/sec log rate |

---

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Hardcoding Grafana admin password in `docker-compose.yaml` | Credentials in version control | Use `.env` file; add `.env` to `.gitignore`; set `GF_SECURITY_ADMIN_PASSWORD` from env var |
| Exposing Loki port (3100) on `0.0.0.0` without auth | Any host on the network can push or query logs | Bind to `127.0.0.1:3100` unless external access is required; add Nginx basic auth if needed |
| Exposing Prometheus port (9090) publicly | Metrics expose service topology, internal addresses, and timing | Bind to `127.0.0.1:9090`; access only via Grafana datasource within Docker network |
| Grafana anonymous access enabled | Anyone can view dashboards | Set `GF_AUTH_ANONYMOUS_ENABLED=false` (default) — do not enable for operator dashboards |

---

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| No pre-built dashboards — operators must build queries from scratch | Grafana is useless for operators who don't know LogQL | Provision at least one Logs Overview dashboard and one Container Health dashboard as code |
| Dashboard panels use raw log tables without level-based color coding | Error lines invisible among info logs | Apply field override coloring: `level=error` → red, `level=warn` → orange |
| Log explorer uses default time range (last 1h) | Operators miss errors from startup or previous shifts | Set dashboard default time range to last 24h; add a time-range variable |
| cAdvisor dashboard shows all metrics including irrelevant ones | Operators overwhelmed, cannot find restart counts | Use a focused dashboard: container restart count, CPU%, memory% — 3 panels maximum for POC |

---

## "Looks Done But Isn't" Checklist

- [ ] **Alloy target discovery:** Verify ALL Docker containers (including Dapr sidecars) appear in Alloy's discovered targets at `http://localhost:12345` — not just application services
- [ ] **Loki retention:** Confirm `compactor.retention_enabled: true` AND `limits_config.retention_period` are both set — either alone does nothing
- [ ] **Structured logs flowing:** Query `{service="consumer"} | json | level="error"` returns results — not just `{service="consumer"} |= "error"` text search
- [ ] **Datasource UIDs stable:** Run `docker compose down -v && docker compose up -d`, open Grafana, confirm all dashboard panels load without "Data source not found"
- [ ] **Prometheus scraping cAdvisor:** Check Prometheus Targets page — cAdvisor target shows state=UP, not Down
- [ ] **Grafana dashboards provisioned as code:** No dashboard was created manually in the UI — all dashboards survive container recreation
- [ ] **Init container log gap documented:** `iiot-mongo-init`, `iiot-kafka-init` logs are absent from Loki — this is documented in the dashboard, not treated as a bug
- [ ] **No plaintext secrets in compose file:** `GF_SECURITY_ADMIN_PASSWORD` and any tokens come from environment variables, not hardcoded values

---

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Loki disk full (no retention configured) | HIGH | Stop Loki; delete old chunks from volume manually; add retention config; restart. Expect data loss. |
| Promtail chosen instead of Alloy | MEDIUM | Replace image and rewrite config in Alloy syntax; `alloy convert` command automates most of it |
| Loki Docker driver locking service startup | HIGH | Remove `logging:` blocks from all compose services; add Alloy container; redeploy entire stack |
| Dashboard UID mismatch after `down -v` | LOW | Add explicit `uid:` to datasource provisioning YAML; update dashboard JSON to match; commit |
| High cardinality causing Loki OOM | HIGH | Rewrite Alloy pipeline stages to remove high-cardinality labels; delete affected Loki streams; restart Loki with new config. May require full index rebuild. |
| cAdvisor CPU starvation | LOW | Add `--docker_only=true --housekeeping_interval=10s` to cAdvisor command; restart container |

---

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Loki Docker driver hard dependency | Infrastructure setup | Start Loki, stop it, verify other containers still run |
| Promtail vs Alloy choice | Infrastructure setup | Check image name in compose file — must be `grafana/alloy` |
| Dapr sidecar log visibility | Log collection integration | Query `{container_name=~".*dapr.*"}` in Loki — must return results |
| High label cardinality | Logging pipeline configuration | Run `loki_ingester_streams_created_total` in Prometheus — should be <200 streams |
| Missing retention config | Infrastructure setup | Check Loki compactor logs for "retention enabled" message |
| Unstructured logs | Structured logging phase | `{service="consumer"} \| json \| level="error"` returns results in Loki |
| Datasource UID mismatch | Dashboard provisioning | `docker compose down -v` + restart; all panels load without errors |
| cAdvisor overhead | Infrastructure setup | `docker stats cadvisor` shows <2% CPU on idle stack |
| Alloy loses logs on restart | Log collection integration | Restart `iiot-consumer`; verify no log gap in Grafana |
| Init container log gap | Dashboard/validation | Document gap in dashboard description; verify init container logs via `docker logs` |

---

## Sources

- [Grafana Alloy — Migrate from Promtail (Official)](https://grafana.com/docs/alloy/latest/set-up/migrate/from-promtail/)
- [Grafana Loki — Label Best Practices (Official)](https://grafana.com/docs/loki/latest/get-started/labels/bp-labels/)
- [Grafana Loki — Cardinality (Official)](https://grafana.com/docs/loki/latest/get-started/labels/cardinality/)
- [Grafana Loki — Log Retention (Official)](https://grafana.com/docs/loki/latest/operations/storage/retention/)
- [Grafana Loki — Docker Driver (Official)](https://grafana.com/docs/loki/latest/send-data/docker-driver/)
- [Grafana Alloy — loki.source.docker will not start for non-running containers (GitHub Issue #3408)](https://github.com/grafana/alloy/issues/3408)
- [Grafana Alloy — Docker logs not forwarded after container restart (GitHub Issue #691)](https://github.com/grafana/alloy/issues/691)
- [Grafana Alloy — loki.source.docker errors with multi-network containers (GitHub Issue #1014)](https://github.com/grafana/alloy/issues/1014)
- [Grafana Loki — Out of Order Ingestion Guide](https://grafana.com/blog/2024/01/04/the-concise-guide-to-loki-how-to-work-with-out-of-order-and-older-logs/)
- [Practical Guide: Grafana Alloy + Loki in Docker (kycha-blog.org)](https://kycha-blog.org/posts/practical-guide-grafana-alloy-loki-docker)
- [Grafana Labs Community — Docker Promtail or Alloy? (confirmed Promtail EOL)](https://community.grafana.com/t/docker-promtail-or-alloy/147833)
- [Prometheus — cAdvisor Docker Monitoring Guide (Official)](https://prometheus.io/docs/guides/cadvisor/)
- [How to Run Loki in Docker and Docker Compose (2026)](https://oneuptime.com/blog/post/2026-01-21-loki-docker-compose/view)
- [Grafana Community — Dashboard provisioning datasource UID conflicts](https://community.grafana.com/t/provisioning-dashboards-data-sources-uid-conflicts/127762)
- [Grafana — Provision Grafana documentation (Official)](https://grafana.com/docs/grafana/latest/administration/provisioning/)

---
*Pitfalls research for: Docker Compose observability layer (Loki + Grafana Alloy + Prometheus + cAdvisor) on IIoT pipeline*
*Researched: 2026-03-04*
