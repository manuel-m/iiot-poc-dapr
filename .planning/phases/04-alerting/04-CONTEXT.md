# Phase 4: Alerting - Context

**Gathered:** 2026-03-05
**Status:** Ready for planning

<domain>
## Phase Boundary

Add two Grafana alert rules provisioned as code: (1) error rate alert that fires when any service logs excessive errors, and (2) container restart alert that fires when any container restarts unexpectedly. Both rules survive container recreation. No external notification channels — Grafana UI only.

</domain>

<decisions>
## Implementation Decisions

### Error rate alert (ALRT-01)
- Per-service threshold — alert fires when any individual service exceeds the error rate limit
- All 5 app services monitored: api, consumer, rule-engine, opcua-server, opcua-gateway
- Sustained duration required — alert enters pending state before firing (reduces false positives from transient spikes)
- LogQL query against Loki using `{level="error"}` label with service grouping

### Restart alert (ALRT-02)
- Any restart = alert — no threshold, any container restart increment triggers the alert
- All long-running containers monitored: app services, Dapr sidecars, infrastructure (Kafka, MongoDB, InfluxDB, Mosquitto), observability (Loki, Prometheus, Alloy, Grafana)
- Init containers excluded (they exit by design)
- Auto-resolve when container stabilizes (no new restarts for the configured period)
- PromQL against cAdvisor metrics using `name` label (matching the working Phase 3 container-health dashboard)

### Notification channel
- Grafana UI only — alerts visible in Grafana's Alerting page
- No external notifications (email, Slack, webhook) — POC scope

### Claude's Discretion
- Exact error rate threshold and evaluation window (informed by 10% anomaly rate on 30 machines x 3 sensors)
- Pending duration before alert fires
- Auto-resolve timing for restart alerts
- Alert annotation markers on existing dashboards (vs Alerting page only)
- Provisioning file structure (within existing `observability/grafana/provisioning/` tree)
- Grafana folder for alert rules (same 'IIoT' folder or separate)
- Evaluation interval (1 min vs 5 min)
- Read-only vs writable provisioning mount for alert rules
- Alert rule labels and summary/description text
- Contact point configuration (default Grafana receiver)

</decisions>

<specifics>
## Specific Ideas

- Datasource UIDs are stable strings: `"loki"` for Loki, `"prometheus"` for Prometheus — alert rules must reference these UIDs
- Existing provisioning mount is read-only (`:ro`) — consistent pattern for immutable-as-code approach
- Dashboard provider already provisions from `observability/grafana/provisioning/dashboards/json/` — alerting provisioning follows parallel structure
- Grafana 12.4.0 uses unified alerting (not legacy alerting) — provisioning format must match Grafana 12 unified alerting schema

</specifics>

<code_context>
## Existing Code Insights

### Reusable Assets
- `observability/grafana/provisioning/datasources/datasources.yaml`: Loki (`uid: "loki"`) + Prometheus (`uid: "prometheus"`) already provisioned
- `observability/grafana/provisioning/dashboards/provider.yaml`: Dashboard provider pattern to reference for alert rule provisioning
- `observability/grafana/provisioning/dashboards/json/`: Two dashboard JSONs (log-overview, container-health) already working
- cAdvisor container metrics already scraped by Prometheus (container_cpu_usage_seconds_total, container_memory_usage_bytes, etc.)
- Alloy pipeline already extracts `service` and `level` labels into Loki

### Established Patterns
- Provisioning directory: `observability/grafana/provisioning/` mounted as `:ro` to `/etc/grafana/provisioning`
- Dashboard folder: `IIoT` with `folderUid: 'iiot'`
- Docker Compose volume mounts: single provisioning mount covers datasources + dashboards — alerting provisioning goes through the same mount
- Grafana anonymous access with Viewer role — alert viewing doesn't require login

### Integration Points
- `docker-compose.yaml`: Grafana service — may need additional volume mount if alert provisioning uses a separate path
- `observability/grafana/provisioning/`: Add alerting subdirectory for alert rule YAML/JSON files
- Loki queries: `{service=~".+", level="error"}` for error rate across services
- Prometheus queries: cAdvisor restart count metrics for container restart detection
- Existing dashboards may need annotation datasource config to show alert markers

</code_context>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 04-alerting*
*Context gathered: 2026-03-05*
