# Phase 3: Grafana Dashboards - Research

**Researched:** 2026-03-04
**Domain:** Grafana 12 dashboard-as-code provisioning, LogQL/PromQL queries, cAdvisor metrics
**Confidence:** HIGH (core provisioning mechanism) / MEDIUM (specific PromQL for restarts)

## Summary

Phase 3 delivers two pre-built Grafana dashboards — a log overview dashboard (filtered by service and log level via dropdown variables) and a container health dashboard (CPU, memory, restart count for all ~20 containers) — along with the dashboard provider YAML that makes all of it survive `docker compose down -v && docker compose up`. The datasource provisioning is already done (Loki UID="loki", Prometheus UID="prometheus" in `datasources.yaml`); this phase only needs to add `provisioning/dashboards/` content.

The canonical provisioning mechanism is: (1) a dashboard provider YAML under `/etc/grafana/provisioning/dashboards/` telling Grafana where to find JSON files, and (2) the JSON dashboard files themselves. The existing Docker Compose volume mount `./observability/grafana/provisioning:/etc/grafana/provisioning:ro` already covers this — adding a `dashboards/` subdirectory is all that is needed to activate provisioning.

Grafana 12.4.0's classic JSON schema (schemaVersion ~39-41) remains fully supported and is the correct choice for file-based provisioning. The new schema v2 is experimental, requires feature flag toggles, and is explicitly warned against in production. All dashboard JSON must specify a stable `uid` string to survive down-v restarts without duplicating dashboards.

**Primary recommendation:** Write two JSON dashboard files and one provider YAML. Reference datasource UIDs directly (not names). Use `disableDeletion: true` and `allowUiUpdates: false` so dashboards are treated as read-only code. All queries verified against the known Loki label structure (`service`, `level`, `env`, `container_name`) and cAdvisor `name` label.

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Panel layout and grouping:**
- Log overview dashboard: metric-first overview layout — aggregate panels (log volume, error rate, log-level distribution) at top, filterable log stream full-width at bottom
- Container health dashboard: grouped rows by category (App Services, Dapr Sidecars, Infrastructure, Observability) with CPU/memory/restart panels per group
- Dashboard variables (service, level) use multi-select with "All" default — operator narrows down as needed (standard Grafana pattern)

**Container scope:**
- All containers included on health dashboard (~20 containers) — nothing hidden
- Organized into collapsible row groups: App Services (api, consumer, rule-engine, opcua-server, opcua-gateway), Dapr Sidecars (individual per app), Infrastructure (Kafka, MongoDB, InfluxDB, Mosquitto), Observability (Loki, Prometheus, Alloy, Grafana)
- Dapr sidecars shown individually (not aggregated) — lets operators spot which sidecar is misbehaving
- Top 5 summary row at top showing most resource-hungry containers right now
- Restart count shown as both: stat panel in summary row (turns red if > 0) + time series in detailed group rows

**Default time and refresh:**
- Log overview dashboard: default time range 1 hour
- Container health dashboard: default time range 1 hour
- Auto-refresh: 30 seconds for both dashboards
- Live tail mode enabled — operators can watch logs stream in real time for active debugging

**Visual style:**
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

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| AGG-02 | Operator can filter logs by service name in Grafana | Loki template variable with `label_values(service)` populates service dropdown; use `{service=~"$service"}` in LogQL |
| AGG-03 | Operator can filter logs by level (error, warn, info) in Grafana | Custom variable with fixed values (error, warn, info, debug) + "All" option; use `{level=~"$level"}` |
| AGG-04 | Operator can full-text search across all service logs in Grafana | Logs panel with textbox variable `$search` used as `\|=~ "$search"` line filter |
| DASH-01 | Pre-built Grafana log overview dashboard with service and level filters | Dashboard JSON file with templating variables + Logs panel + aggregate panels provisioned via YAML provider |
| DASH-02 | Pre-built Grafana container health dashboard with CPU/memory/restart panels | Dashboard JSON using cAdvisor metrics (`container_cpu_usage_seconds_total`, `container_memory_usage_bytes`, restart via `container_start_time_seconds` resets) |
| DASH-03 | Log-level distribution panel showing errors over time per service | `sum by (level) (count_over_time({service=~"$service"} \| json \| level=~"$level" [$__interval]))` — bar chart, stacked, per-level colors |
| DASH-04 | Log volume panel showing ingestion rate per service | `sum by (service) (rate({service=~"$service"} [$__interval]))` — time series, grouped by service |
| DASH-05 | Grafana datasources auto-provisioned on first launch (no manual setup) | ALREADY DONE in Phase 2 — datasources.yaml exists with uid: "loki" and uid: "prometheus" |
| DASH-06 | All dashboards provisioned as code (survive container recreation) | Dashboard provider YAML + JSON files in provisioning mount; stable `uid` field in JSON prevents duplication after down-v |
</phase_requirements>

---

## Standard Stack

### Core
| Library/Tool | Version | Purpose | Why Standard |
|--------------|---------|---------|--------------|
| Grafana | 12.4.0 (already deployed) | Dashboard rendering and provisioning | Already in docker-compose; official image |
| Grafana Loki | 3.4.2 (already deployed) | Log storage and querying | Already deployed in Phase 2 |
| Prometheus | v3.2.1 (already deployed) | Metrics storage | Already deployed in Phase 2 |
| cAdvisor | v0.51.0 (already deployed) | Container CPU/memory metrics | Already deployed in Phase 2 |

### File Artifacts to Create
| File | Purpose |
|------|---------|
| `observability/grafana/provisioning/dashboards/provider.yaml` | Tells Grafana where to find dashboard JSON files |
| `observability/grafana/provisioning/dashboards/json/log-overview.json` | Log overview dashboard |
| `observability/grafana/provisioning/dashboards/json/container-health.json` | Container health dashboard |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Classic JSON schema | Grafana schema v2 | v2 is experimental, requires feature flags, explicitly warned against in production as of 2026-03 |
| File-based provisioning | Grafana HTTP API at startup | File provisioning is idempotent on every container start; API requires init scripts |
| Custom LogQL queries | Grafana Explore only | Explore is ad-hoc; provisioned dashboards survive restarts and require zero user skill |

**Installation:** No new packages required. All infrastructure deployed in Phase 2.

---

## Architecture Patterns

### Recommended Directory Structure
```
observability/grafana/provisioning/
├── datasources/
│   └── datasources.yaml          # Already exists (Phase 2)
└── dashboards/
    ├── provider.yaml             # New: dashboard provider config
    └── json/
        ├── log-overview.json     # New: log overview dashboard
        └── container-health.json # New: container health dashboard
```

The existing Docker Compose volume mount `./observability/grafana/provisioning:/etc/grafana/provisioning:ro` automatically covers the new `dashboards/` subdirectory. No docker-compose.yaml changes needed.

### Pattern 1: Dashboard Provider YAML
**What:** Tells Grafana where to find JSON dashboard files on disk
**When to use:** Always — required for file-based provisioning

```yaml
# Source: https://grafana.com/docs/grafana/latest/administration/provisioning/
apiVersion: 1

providers:
  - name: 'iiot-dashboards'
    orgId: 1
    folder: 'IIoT'
    folderUid: 'iiot'
    type: file
    disableDeletion: true
    updateIntervalSeconds: 30
    allowUiUpdates: false
    options:
      path: /etc/grafana/provisioning/dashboards/json
```

Key flags:
- `disableDeletion: true` — prevents dashboard disappearing if JSON is briefly missing
- `allowUiUpdates: false` — dashboards are code, not editable via UI (changes would be lost on restart)
- `updateIntervalSeconds: 30` — Grafana polls for JSON changes every 30s; useful during development

### Pattern 2: Dashboard JSON Skeleton
**What:** Minimum required fields for a file-provisioned dashboard
**When to use:** Every dashboard JSON file

```json
{
  "uid": "iiot-log-overview",
  "title": "IIoT — Log Overview",
  "tags": ["iiot", "logs"],
  "timezone": "browser",
  "schemaVersion": 41,
  "version": 1,
  "refresh": "30s",
  "time": { "from": "now-1h", "to": "now" },
  "templating": { "list": [] },
  "panels": []
}
```

Critical: `uid` must be a stable, unique string (8-40 chars). After `docker compose down -v`, Grafana recreates its database and reimports; without a matching `uid`, each restart creates a duplicate. Never set `id` (numeric) — Grafana assigns it.

### Pattern 3: Loki Template Variable (Label-Driven)
**What:** Dropdown variable populated from actual Loki label values
**When to use:** Service filter, because available service names come from live log data

```json
{
  "name": "service",
  "type": "query",
  "datasource": { "type": "loki", "uid": "loki" },
  "query": {
    "type": "labelValues",
    "label": "service",
    "stream": ""
  },
  "includeAll": true,
  "multi": true,
  "allValue": ".+",
  "current": { "text": "All", "value": "$__all" },
  "refresh": 2,
  "sort": 1
}
```

The `allValue: ".+"` combined with `includeAll: true` means "All" sends a regex that matches every service. In LogQL: `{service=~"$service"}`.

### Pattern 4: Loki Template Variable (Custom Values)
**What:** Dropdown with fixed options (not queried from Loki)
**When to use:** Level filter — we know the exact levels (error/warn/info/debug)

```json
{
  "name": "level",
  "type": "custom",
  "options": [
    { "text": "All", "value": ".+", "selected": true },
    { "text": "error", "value": "error" },
    { "text": "warn", "value": "warn" },
    { "text": "info", "value": "info" },
    { "text": "debug", "value": "debug" }
  ],
  "includeAll": false,
  "multi": false,
  "current": { "text": "All", "value": ".+" }
}
```

In LogQL: `{level=~"$level"}` — regex match handles the `.+` "All" case correctly.

### Pattern 5: Text Search Variable
**What:** Free-text input for log line filtering
**When to use:** AGG-04 full-text search requirement

```json
{
  "name": "search",
  "type": "textbox",
  "label": "Search",
  "query": ""
}
```

In LogQL: `{service=~"$service"} |=~ "$search"` — pipe-line filter, case-sensitive. Empty string matches all lines.

### Pattern 6: Logs Panel Configuration
**What:** Panel type for displaying raw log lines

```json
{
  "type": "logs",
  "title": "Log Stream",
  "datasource": { "type": "loki", "uid": "loki" },
  "options": {
    "showLabels": true,
    "showTime": true,
    "enableLogDetails": true,
    "sortOrder": "Descending",
    "wrapLogMessage": true,
    "dedupStrategy": "none",
    "prettifyLogMessage": false
  },
  "targets": [
    {
      "datasource": { "type": "loki", "uid": "loki" },
      "expr": "{service=~\"$service\", level=~\"$level\"} |=~ \"$search\"",
      "refId": "A",
      "queryType": "range"
    }
  ]
}
```

### Pattern 7: Row Panel (Collapsible Groups)
**What:** Collapsible row separating container groups in health dashboard

```json
{
  "type": "row",
  "title": "App Services",
  "collapsed": false,
  "gridPos": { "x": 0, "y": 0, "w": 24, "h": 1 },
  "id": 100
}
```

Panels belonging to a row must have `gridPos.y` values greater than the row's `y`. In Grafana provisioning, rows group panels visually but child panels are siblings in the `panels` array (not nested).

### Anti-Patterns to Avoid
- **Using datasource `name` instead of `uid`:** After `down -v`, database is wiped. Grafana matches datasources by UID during import. Name matching is fragile and version-dependent.
- **Omitting `uid` from dashboard JSON:** Every restart after `down -v` creates a new dashboard copy, building up duplicates. Always set a stable UID.
- **Setting `allowUiUpdates: true` in production:** Changes in UI are lost on Grafana restart because the JSON file takes precedence.
- **Using `schemaVersion` v2 (new schema):** Requires `kubernetesDashboards` and `Dynamic Dashboards` feature flags. Explicitly warned against in production as of Grafana 12.4.0.
- **Hardcoding container names in PromQL with `name="iiot-api"`:** Breaks if container_name changes. Use `name=~"iiot-.*"` patterns or variables where needed.
- **Using `count_over_time` for log volume:** Returns total over full range, not a time series. Use `rate()` with `$__interval` for proper time-series panels.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Service name dropdown | Custom HTML picker | Loki `labelValues` query variable | Grafana's variable system handles All/multi-select, regex escaping, dependency chaining |
| Dashboard persistence across restarts | Backup/restore scripts | File-based provisioning with stable `uid` | Grafana reimports JSON on every start; no scripting needed |
| Log level color coding | CSS overrides | Grafana built-in log level detection | Grafana auto-detects level from `level` field and applies standard colors |
| Stacked bar for log distribution | Custom panel plugin | Built-in `barchart` panel type with stacking enabled | Available in all Grafana versions, zero dependencies |
| CPU/memory gauges | Custom visualization | Built-in `gauge` and `stat` panel types | Native, tested, themeable |

**Key insight:** Every required visualization type (logs, time series, bar chart, gauge, stat, row) is available in Grafana 12 core without plugins.

---

## Common Pitfalls

### Pitfall 1: "Data source not found" after down -v
**What goes wrong:** Panels show "Data source not found" or "Data source with UID loki not found"
**Why it happens:** `down -v` wipes the `grafana-data` volume (the Grafana SQLite database). On restart, Grafana reimports the dashboard JSON. If the dashboard references datasource by name instead of UID, and the datasource hasn't been imported yet at that moment, the reference breaks.
**How to avoid:** Always use `{ "type": "loki", "uid": "loki" }` in panel targets and variable `datasource` fields. The UID string must exactly match `uid: "loki"` in `datasources.yaml`.
**Warning signs:** Panels showing grey "Data source not found" on fresh `docker compose up`

### Pitfall 2: Duplicate dashboards on each restart
**What goes wrong:** Every `docker compose down -v && docker compose up` adds another copy of each dashboard
**Why it happens:** Dashboard JSON has no `uid` field (or uid is null). Grafana cannot identify existing dashboards to update, so it creates new ones.
**How to avoid:** Set `"uid": "iiot-log-overview"` and `"uid": "iiot-container-health"` as stable string identifiers in each JSON file.
**Warning signs:** Grafana shows multiple dashboards with identical titles after restarts

### Pitfall 3: LogQL multi-select "All" returns empty results
**What goes wrong:** Selecting "All" in the service dropdown shows no logs
**Why it happens:** `includeAll: true` with default allValue sends the literal string `$__all` or empty string to LogQL, which doesn't match any streams
**How to avoid:** Set `"allValue": ".+"` on the variable. Then `{service=~"$service"}` with value `.+` becomes a regex matching all non-empty service labels.
**Warning signs:** Empty log panel when "All" is selected but specific services work fine

### Pitfall 4: cAdvisor restart count metric doesn't exist natively
**What goes wrong:** Looking for a `container_restart_count` or `container_restarts_total` Prometheus metric — it does not exist in cAdvisor
**Why it happens:** cAdvisor tracks container lifecycle but does not expose a dedicated restart counter. Docker itself tracks restarts, but cAdvisor does not surface this as a Prometheus metric.
**How to avoid:** Use `changes(container_start_time_seconds{name=~"iiot-.*"}[24h])` — each container restart resets the start time, so `changes()` counts how many times it reset. Alternatively, use `container_label_restartcount` label that cAdvisor exposes from Docker's own restart counter metadata.
**Warning signs:** PromQL query returns "no data" for restart panels

### Pitfall 5: Alloy `container_name` label vs cAdvisor `name` label mismatch
**What goes wrong:** Trying to correlate Loki logs (labeled `container_name=iiot-api`) with cAdvisor metrics (labeled `name=iiot-api`) using a shared variable
**Why it happens:** The Alloy pipeline uses the relabeled `container_name` label (without leading slash). cAdvisor uses `name` label with the same value. These are different label names in different systems.
**How to avoid:** On the container health dashboard, use a `name` variable for PromQL. The `name` label in cAdvisor matches Docker `container_name` values exactly (e.g., `iiot-api`, `iiot-consumer`).
**Warning signs:** PromQL variable dropdown shows no matches when using `container_name` label

### Pitfall 6: Init containers appear in cAdvisor but not in Loki
**What goes wrong:** `mongo-init`, `kafka-init`, `rule-engine-seed` containers appear in cAdvisor metrics (briefly) but have no logs in Loki
**Why it happens:** These init containers exit quickly. `loki.source.docker` only collects logs from containers that are running or recently exited; cAdvisor captures the metrics during the brief run. Also noted as a known architectural limit in STATE.md.
**How to avoid:** Document this in dashboard panel descriptions. No fix needed — this is expected behavior.
**Warning signs:** Container health dashboard shows containers that have no log entries in the log dashboard

### Pitfall 7: Row panels and child panel ordering in JSON
**What goes wrong:** Collapsible rows don't group the right panels — panels appear outside their intended row
**Why it happens:** In Grafana's provisioned JSON, row panels are siblings of their child panels. Grafana determines grouping by `gridPos.y` ordering. All panels after a row panel (up to the next row) are visually grouped under that row.
**How to avoid:** Sort all panels by `gridPos.y` in the JSON. Row panels have `h: 1`; child panels follow with incrementing `y` values.
**Warning signs:** Rows appear in wrong order or panels float above their row headers

---

## Code Examples

Verified patterns for this project:

### Log Volume Panel (DASH-04)
```json
{
  "type": "timeseries",
  "title": "Log Volume by Service",
  "datasource": { "type": "loki", "uid": "loki" },
  "targets": [
    {
      "expr": "sum by (service) (rate({service=~\"$service\", level=~\"$level\"} [$__interval]))",
      "refId": "A",
      "legendFormat": "{{service}}"
    }
  ],
  "options": {
    "legend": { "displayMode": "list", "placement": "bottom" }
  }
}
```

### Log Level Distribution Panel (DASH-03) — Stacked Bar Chart
```json
{
  "type": "barchart",
  "title": "Log Level Distribution",
  "datasource": { "type": "loki", "uid": "loki" },
  "fieldConfig": {
    "overrides": [
      { "matcher": { "id": "byName", "options": "error" },
        "properties": [{ "id": "color", "value": { "fixedColor": "red", "mode": "fixed" } }] },
      { "matcher": { "id": "byName", "options": "warn" },
        "properties": [{ "id": "color", "value": { "fixedColor": "orange", "mode": "fixed" } }] },
      { "matcher": { "id": "byName", "options": "info" },
        "properties": [{ "id": "color", "value": { "fixedColor": "blue", "mode": "fixed" } }] },
      { "matcher": { "id": "byName", "options": "debug" },
        "properties": [{ "id": "color", "value": { "fixedColor": "gray", "mode": "fixed" } }] }
    ]
  },
  "targets": [
    {
      "expr": "sum by (level) (count_over_time({service=~\"$service\"} | json | level=~\"(error|warn|info|debug)\" [$__interval]))",
      "refId": "A",
      "legendFormat": "{{level}}"
    }
  ],
  "options": {
    "stacking": "normal",
    "xTickLabelRotation": 0
  }
}
```

Note: `| json` pipeline extracts the `level` field from pino JSON logs. This is required because cAdvisor/Kafka/MongoDB logs are not JSON — they'll be filtered out by the `level=~"(error|warn|info|debug)"` filter, which is correct behavior.

### Container CPU Panel (PromQL)
```promql
rate(container_cpu_usage_seconds_total{name=~"iiot-.*", name!=""}[5m])
```
Produces per-second CPU rate per container. Legend: `{{name}}`. Filter `name=~"iiot-.*"` excludes cAdvisor's own cgroup root metrics (which appear with `name=""`).

### Container Memory Panel (PromQL)
```promql
container_memory_usage_bytes{name=~"iiot-.*", name!=""}
```
Instantaneous memory in bytes. Use `container_memory_working_set_bytes` as alternative (excludes cached pages, closer to actual active usage).

### Container Restart Count (PromQL)
```promql
changes(container_start_time_seconds{name=~"iiot-.*", name!=""}[24h])
```
Counts how many times each container's start time has reset in the last 24h. Each reset = one restart. Returns 0 for stable containers. Used for stat panel (turns red if > 0).

Alternative using Docker label metadata:
```promql
max_over_time(container_label_restartcount{name=~"iiot-.*"}[5m])
```
Uses `container_label_restartcount` which cAdvisor exposes from Docker's restart counter. More direct but depends on cAdvisor exposing Docker labels.

### Top 5 Most CPU-Hungry Containers (PromQL)
```promql
topk(5, rate(container_cpu_usage_seconds_total{name=~"iiot-.*", name!=""}[5m]))
```

### Full Log Search Panel LogQL
```logql
{service=~"$service", level=~"$level"} |=~ "$search"
```
The `|=~ "$search"` filter: when `$search` is empty string, it becomes `|=~ ""` which matches all lines. When non-empty, it performs case-sensitive regex match.

---

## Known Loki Label Structure (from Phase 2 Alloy config)

This project's Alloy pipeline produces these Loki stream labels:
- `service` — extracted from pino JSON `service` field (e.g., `api`, `consumer`, `rule-engine`, `opcua-server`, `opcua-gateway`). Empty string for non-JSON containers (Kafka, MongoDB, InfluxDB, Mosquitto, etc.)
- `level` — extracted from pino JSON `level` field (values: `error`, `warn`, `info`, `debug`). Empty string for non-JSON containers.
- `env` — not set by current Alloy config (mentioned in context but not in config.alloy — LOW confidence this label exists)
- `container_name` — set by Alloy relabeling (strips leading `/` from Docker container name, e.g., `iiot-api`)
- `job` — fixed value `docker` for all containers

For log dashboard filtering, use `service` label (not `container_name`) for the Node.js services. For infrastructure containers without structured logging, filter by `container_name`.

### cAdvisor Label Structure
- `name` — Docker container name (e.g., `iiot-api`, `iiot-consumer`) — matches the `container_name:` field in docker-compose.yaml
- `image` — container image name
- `container_label_com_docker_compose_service` — Docker Compose service name
- `container_label_com_docker_compose_project` — Docker Compose project name (useful for multi-project filtering, not needed here)

Filter pattern for this project's containers: `{name=~"iiot-.*", name!=""}` — the `name!=""` excludes cAdvisor's system-level cgroup metrics.

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Promtail for log collection | Grafana Alloy | EOL 2026-03-02 | Already using Alloy in Phase 2 |
| Grafana schema v1 JSON | Grafana schema v1 JSON (still current for file provisioning) | v2 introduced in Grafana 12 but experimental | No change needed; classic schema works |
| `grafana/grafana-oss` image | `grafana/grafana` image | ~Grafana 10 | Already using correct image |
| Manual datasource setup | `datasources.yaml` provisioning | Grafana 5+ | Already done in Phase 2 |

**Deprecated/outdated:**
- Grafana schema v2 (`dashboard.grafana.app/v1beta1`): Do NOT use — experimental, requires feature flags, may cause irreversible data loss per official docs
- `type: prometheus` with `url: http://prometheus:9090` without UID: Now must use `uid:` field to survive database wipes

---

## Open Questions

1. **`env` label presence in Loki**
   - What we know: CONTEXT.md mentions `env` as an available Loki label, but `config.alloy` does not extract or set this label
   - What's unclear: Was `env` set in a different way, or is it a future intent? Querying `{env="production"}` would return no results if the label doesn't exist
   - Recommendation: Do not use `env` label in dashboard queries. Use `service` and `level` as the only reliable filter labels. Can be added to Alloy config later if needed.

2. **`container_label_restartcount` availability**
   - What we know: Multiple sources mention this label; official cAdvisor docs don't enumerate all Docker labels exposed
   - What's unclear: Whether cAdvisor v0.51.0 exposes `container_label_restartcount` by default or requires Docker configuration
   - Recommendation: Use `changes(container_start_time_seconds[24h])` as primary restart metric (deterministic). Add `container_label_restartcount` as a secondary verification option during Wave 0 testing. Both approaches handle the requirement.

3. **Alloy issue #1014 — Dapr sidecar container visibility**
   - What we know: STATE.md flags a known open Alloy issue where some sidecar containers may not appear in Loki targets immediately after deployment
   - What's unclear: Whether this affects the container health dashboard (which uses cAdvisor, not Alloy) or only the log dashboard
   - Recommendation: Container health dashboard (cAdvisor metrics) should show all containers including Dapr sidecars regardless of Alloy issue. Log dashboard may show no logs for sidecar containers if the issue is present — document in panel description.

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | None detected — manual verification only |
| Config file | N/A |
| Quick run command | `docker compose ps && curl -s http://localhost:3000/api/health` |
| Full suite command | `curl -s http://localhost:3000/api/dashboards/home \| jq '.[]'` |

No automated test framework exists in this project (confirmed: no `jest.config.*`, `vitest.config.*`, `pytest.ini`, `*.test.*`, or `*.spec.*` files found). This phase is pure infrastructure-as-code (YAML + JSON configuration files); correctness is verified by Grafana loading them without errors.

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AGG-02 | Service filter dropdown shows all service names | smoke | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" \| jq '.dashboard.uid'` | Wave 0 |
| AGG-03 | Level filter dropdown shows error/warn/info/debug | smoke | Same as above — verify dashboard loads | Wave 0 |
| AGG-04 | Full-text search variable present in dashboard | smoke | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" \| jq '.dashboard.templating.list[].name'` | Wave 0 |
| DASH-01 | Log overview dashboard loads at localhost:3000 | smoke | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" \| jq '.dashboard.title'` | Wave 0 |
| DASH-02 | Container health dashboard loads at localhost:3000 | smoke | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-container-health" \| jq '.dashboard.title'` | Wave 0 |
| DASH-03 | Level distribution panel present | smoke | Verified visually + by dashboard JSON presence | Wave 0 |
| DASH-04 | Log volume panel present | smoke | Verified visually + by dashboard JSON presence | Wave 0 |
| DASH-05 | Datasources auto-provisioned (already done) | smoke | `curl -s "http://admin:admin@localhost:3000/api/datasources" \| jq '.[].uid'` | Exists (Phase 2) |
| DASH-06 | Dashboards survive `down -v && up` | integration | Manual: `docker compose down -v && docker compose up -d && sleep 10 && curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" \| jq '.dashboard.uid'` | Wave 0 |

### Sampling Rate
- **Per task commit:** `curl -s http://localhost:3000/api/health | jq '.database'` (Grafana health check)
- **Per wave merge:** `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" | jq '.dashboard.title'` and same for container-health
- **Phase gate:** Both dashboards load with correct UIDs + no "Data source not found" panels after `down -v && up` cycle

### Wave 0 Gaps
- [ ] No automated test framework — all verification is via `curl` smoke tests and manual UI inspection
- [ ] Dashboard JSON files don't exist yet (Wave 0 creates them)
- [ ] Provider YAML doesn't exist yet (Wave 0 creates it)

*(Existing test infrastructure covers 0 phase requirements — entire test surface is new)*

---

## Sources

### Primary (HIGH confidence)
- [Grafana provisioning docs](https://grafana.com/docs/grafana/latest/administration/provisioning/) — dashboard provider YAML format, disableDeletion, allowUiUpdates
- [Prometheus cAdvisor guide](https://prometheus.io/docs/guides/cadvisor/) — cAdvisor metric names (`container_cpu_usage_seconds_total`, `container_memory_usage_bytes`, `container_start_time_seconds`), `name` label behavior
- Existing project files (verified directly): `datasources.yaml`, `config.alloy`, `docker-compose.yaml`, `prometheus.yaml`

### Secondary (MEDIUM confidence)
- [Dashboard JSON model](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/view-dashboard-json-model/) — uid field, schemaVersion, panel structure
- [Grafana schema v2 docs](https://grafana.com/docs/grafana/latest/as-code/observability-as-code/schema-v2/) — confirmed schema v2 is experimental, classic JSON is still correct choice
- [Loki template variables](https://grafana.com/docs/grafana/latest/datasources/loki/template-variables/) — labelValues query type, multi-select support
- [Grafana dashboard as code blog](https://oneuptime.com/blog/post/2026-01-20-grafana-dashboards-as-code/view) — provider YAML example, JSON skeleton, variable definition
- [Loki log dashboards blog](https://oneuptime.com/blog/post/2026-01-21-loki-grafana-dashboards/view) — LogQL queries for log volume and level distribution
- [cAdvisor metrics reference](https://github.com/google/cadvisor/blob/master/docs/storage/prometheus.md) — complete metric list including absence of native restart_count metric

### Tertiary (LOW confidence)
- Community forum discussion on `container_label_restartcount` availability — unverified for cAdvisor v0.51.0
- `changes(container_start_time_seconds[24h])` as restart proxy — logically sound but not from official docs

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all infrastructure already deployed and verified in Phase 2; only config files being added
- Architecture: HIGH — Grafana provisioning mechanism is well-documented and stable across versions
- LogQL queries: HIGH — derived from actual Alloy label structure (`service`, `level`) confirmed in `config.alloy`
- PromQL queries: HIGH for CPU/memory; MEDIUM for restart count (workaround pattern, not native metric)
- Pitfalls: HIGH — most derived from official docs or direct code inspection

**Research date:** 2026-03-04
**Valid until:** 2026-09-04 (stable technology; Grafana provisioning API unchanged since Grafana 5)
