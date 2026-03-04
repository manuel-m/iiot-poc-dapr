# Phase 3: Grafana Dashboards - Context

**Gathered:** 2026-03-04
**Status:** Ready for planning

<domain>
## Phase Boundary

Provision Grafana with auto-configured datasources and two pre-built dashboards (log overview + container health) that work out of the box after `docker compose up`. No manual setup required. Alerting is Phase 4 — this phase is dashboards and datasource provisioning only.

</domain>

<decisions>
## Implementation Decisions

### Panel layout & grouping
- Log overview dashboard: metric-first overview layout — aggregate panels (log volume, error rate, log-level distribution) at top, filterable log stream full-width at bottom
- Container health dashboard: grouped rows by category (App Services, Dapr Sidecars, Infrastructure, Observability) with CPU/memory/restart panels per group
- Dashboard variables (service, level) use multi-select with "All" default — operator narrows down as needed (standard Grafana pattern)

### Container scope
- All containers included on health dashboard (~20 containers) — nothing hidden
- Organized into collapsible row groups: App Services (api, consumer, rule-engine, opcua-server, opcua-gateway), Dapr Sidecars (individual per app), Infrastructure (Kafka, MongoDB, InfluxDB, Mosquitto), Observability (Loki, Prometheus, Alloy, Grafana)
- Dapr sidecars shown individually (not aggregated) — lets operators spot which sidecar is misbehaving
- Top 5 summary row at top showing most resource-hungry containers right now
- Restart count shown as both: stat panel in summary row (turns red if > 0) + time series in detailed group rows

### Default time & refresh
- Log overview dashboard: default time range 1 hour
- Container health dashboard: default time range 1 hour
- Auto-refresh: 30 seconds for both dashboards
- Live tail mode enabled — operators can watch logs stream in real time for active debugging

### Visual style
- Log-level distribution (DASH-03): stacked bar chart — bars stacked by level, shows total volume and proportion at each time bucket
- Log severity colors: standard industry colors — error=red, warn=orange/yellow, info=blue, debug=gray
- Container CPU/memory: gauge + time series combo — current value as gauge/stat at top, historical time series below
- Theme: Grafana system default (dark in v12) — users can switch in their profile

### Claude's Discretion
- Exact panel sizes and grid positioning
- LogQL and PromQL query optimization
- Dashboard JSON provisioning structure
- Grafana folder organization for dashboards
- Exact time bucket intervals for distribution charts
- Panel description text and tooltip content

</decisions>

<specifics>
## Specific Ideas

- Datasource UIDs are already stable strings ("loki", "prometheus") — dashboards must reference these UIDs, not names
- Init containers (mongo-init, kafka-init, rule-engine-seed) won't appear in Loki — note this in dashboard description or annotation
- Loki labels available for queries: `service`, `level`, `env` — domain fields (machineId, sensorType) accessible via `| json` pipeline
- All dashboards provisioned as code (DASH-06) — must survive `docker compose down -v && docker compose up`
- Provisioning directory already mounted: `./observability/grafana/provisioning:/etc/grafana/provisioning:ro`

</specifics>

<code_context>
## Existing Code Insights

### Reusable Assets
- `observability/grafana/provisioning/datasources/datasources.yaml`: Loki + Prometheus datasources already provisioned with stable UIDs
- Grafana v12.4.0 container already configured with anonymous Viewer access
- Provisioning mount point already in docker-compose.yaml

### Established Patterns
- Provisioning directory structure: `observability/grafana/provisioning/` — dashboards will add `dashboards/` subdirectory
- Docker Compose volumes pattern: named volumes for persistence (grafana-data already defined)
- Observability configs live under `observability/` directory

### Integration Points
- `docker-compose.yaml`: Grafana service already defined — may need volume mount update if dashboard provisioning requires additional paths
- `observability/grafana/provisioning/`: Add dashboard provider YAML + JSON dashboard files
- cAdvisor metrics available at prometheus:9090 — container_cpu_usage_seconds_total, container_memory_usage_bytes, etc.
- Node Exporter metrics available for host-level context if needed

</code_context>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 03-grafana-dashboards*
*Context gathered: 2026-03-04*
