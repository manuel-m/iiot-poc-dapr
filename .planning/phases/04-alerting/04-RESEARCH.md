# Phase 4: Alerting - Research

**Researched:** 2026-03-05
**Domain:** Grafana 12 unified alerting — file provisioning, LogQL error-rate rules, PromQL container-restart rules
**Confidence:** HIGH

## Summary

Grafana 12 uses unified alerting exclusively. Alert rules are provisioned via YAML files placed in `provisioning/alerting/` — the same root mount already used by this project. No new Docker volume mount is needed; only a new `alerting/` subdirectory is required under `observability/grafana/provisioning/`. Provisioned alert rules are read-only in the UI (cannot be edited interactively), which matches the project's immutable-as-code philosophy. Read-only (`:ro`) mounts are sufficient because Grafana only reads provisioning files at startup.

For ALRT-01 (error rate), the LogQL query uses `sum by (service) (rate({service=~".+"} | level="error" [5m]))` — a range query against the Loki datasource (uid: `"loki"`). For ALRT-02 (container restart), the PromQL query uses `changes(container_start_time_seconds{name=~"iiot-.*", name!=""}[5m])` against Prometheus (uid: `"prometheus"`) — this is the exact metric already working in the container-health dashboard. Alert rules reference the `grafana-default-email` built-in contact point, which sends no external notifications out of the box, satisfying the "Grafana UI only" constraint.

The alert rule YAML `data` array requires three query nodes: A (datasource query), B (reduce expression to collapse time-series to scalar), C (threshold expression that is the `condition`). The `for` field controls the pending duration before the rule fires.

**Primary recommendation:** Add `observability/grafana/provisioning/alerting/rules.yaml` with both alert rule groups. No changes to `docker-compose.yaml`, no new dependencies, no new containers.

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Error rate alert (ALRT-01)**
- Per-service threshold — alert fires when any individual service exceeds the error rate limit
- All 5 app services monitored: api, consumer, rule-engine, opcua-server, opcua-gateway
- Sustained duration required — alert enters pending state before firing (reduces false positives from transient spikes)
- LogQL query against Loki using `{level="error"}` label with service grouping

**Restart alert (ALRT-02)**
- Any restart = alert — no threshold, any container restart increment triggers the alert
- All long-running containers monitored: app services, Dapr sidecars, infrastructure (Kafka, MongoDB, InfluxDB, Mosquitto), observability (Loki, Prometheus, Alloy, Grafana)
- Init containers excluded (they exit by design)
- Auto-resolve when container stabilizes (no new restarts for the configured period)
- PromQL against cAdvisor metrics using `image` label (not `name`) per Phase 3 cAdvisor discovery pattern

**Notification channel**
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

### Deferred Ideas (OUT OF SCOPE)

None — discussion stayed within phase scope
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| ALRT-01 | Grafana alert fires when error rate exceeds threshold for any service | LogQL `sum by (service) (rate({service=~".+"} | level="error" [5m]))` with reduce+threshold expression chain; `for:` pending period prevents false positives |
| ALRT-02 | Grafana alert fires when a container restarts unexpectedly | PromQL `changes(container_start_time_seconds{name=~"iiot-.*",name!=""}[5m]) > 0` already proven in container-health dashboard; threshold 0 means "any restart" |
</phase_requirements>

---

## Standard Stack

### Core

| Library / Component | Version | Purpose | Why Standard |
|----|---------|---------|--------------|
| Grafana unified alerting | 12.4.0 (already deployed) | Alert rule evaluation and UI display | Built-in to Grafana since v8; legacy alerting fully removed in v11+ |
| Loki datasource (uid: `"loki"`) | 3.4.2 (already deployed) | Source for LogQL error-rate query | Already provisioned; stable UID |
| Prometheus datasource (uid: `"prometheus"`) | already deployed | Source for PromQL restart query | Already provisioned; stable UID |
| cAdvisor `container_start_time_seconds` metric | v0.52.1 (already deployed) | Detects container restarts via time resets | Used and verified by Phase 3 container-health dashboard |

### Supporting

| Component | Version | Purpose | When to Use |
|-----------|---------|---------|-------------|
| `grafana-default-email` contact point | built-in | Default receiver — no external notifications by default | Use as-is; no configuration needed; alerts appear in Grafana UI Alerting page |
| `__expr__` datasource | built-in | Reduce and Threshold expression nodes in the data array | Always required as intermediate nodes between datasource query and alert condition |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| File provisioning (YAML) | Grafana API provisioning | API provisioning is ephemeral without persistent calls; file provisioning survives `down -v` and restarts |
| `changes(container_start_time_seconds)` | `container_label_restartcount` label | `container_label_restartcount` is a label value (string), not a metric — it changes on restart but requires label cardinality tricks to alert on; `changes()` is simpler and already proven |
| `rate({...} | level="error" [5m])` | `count_over_time({...} | level="error" [5m])` | `count_over_time` gives absolute count per window; `rate()` normalises to per-second — rate is better for threshold because it doesn't spike when evaluation window shifts |

**Installation:** No new packages — all components already deployed.

---

## Architecture Patterns

### Provisioning Directory Structure

```
observability/grafana/provisioning/
├── alerting/                          # NEW — add this subdirectory
│   └── rules.yaml                     # NEW — both alert rule groups
├── dashboards/
│   ├── provider.yaml                  # existing
│   └── json/
│       ├── log-overview.json          # existing
│       └── container-health.json      # existing
└── datasources/
    └── datasources.yaml               # existing
```

The existing Docker Compose volume mount `./observability/grafana/provisioning:/etc/grafana/provisioning:ro` already covers the new `alerting/` subdirectory. No docker-compose.yaml changes are required.

### Pattern 1: Grafana Unified Alerting YAML Structure

**What:** Alert rules live in `provisioning/alerting/*.yaml` files. Each file contains one or more rule groups. Each rule group specifies a folder, evaluation interval, and list of rules.

**When to use:** Always — this is the only provisioning format for Grafana-managed alert rules in Grafana 11+.

**Example (minimal complete rule):**
```yaml
# Source: https://grafana.com/docs/grafana/latest/alerting/set-up/provision-alerting-resources/file-provisioning/
apiVersion: 1
groups:
  - orgId: 1
    name: iiot-error-rate
    folder: IIoT
    interval: 1m
    rules:
      - uid: iiot-alrt-01-error-rate
        title: "High Error Rate"
        condition: C
        for: 5m
        noDataState: NoData
        execErrState: Alerting
        annotations:
          summary: "Service {{ $labels.service }} has high error rate"
          description: "Error rate exceeded threshold for 5 minutes"
        labels:
          severity: warning
        data:
          - refId: A
            relativeTimeRange:
              from: 300   # 5-minute lookback
              to: 0
            datasourceUid: "loki"
            model:
              expr: 'sum by (service) (rate({service=~".+"} | level="error" [5m]))'
              queryType: range
              refId: A
          - refId: B
            datasourceUid: "__expr__"
            model:
              type: reduce
              reducer: last
              expression: A
              refId: B
          - refId: C
            datasourceUid: "__expr__"
            model:
              type: threshold
              expression: B
              conditions:
                - evaluator:
                    params: [0.05]       # threshold value — Claude's discretion
                    type: gt
                  unloadEvaluator:
                    params: [0.01]       # auto-resolve below this
                    type: lt
                  query:
                    params: [B]
              refId: C
```

### Pattern 2: PromQL Restart Alert Query

**What:** `changes(container_start_time_seconds{selector}[window])` counts how many times a container's start time was reset within the window. Each restart resets the start time, so a `changes()` value > 0 means a restart occurred.

**When to use:** Container restart detection — this exact metric is used in the working container-health dashboard.

**Confirmed working query from Phase 3 dashboard (HIGH confidence):**
```promql
changes(container_start_time_seconds{name=~"iiot-.*", name!=""}[5m])
```

**Note on `name` vs `image` label:** The CONTEXT.md says to use `image` label per Phase 3 cAdvisor discovery pattern. However, the Phase 3 container-health dashboard currently uses `name` label (23 occurrences of `name=~`, zero of `image=~` in the final JSON). The SUMMARY.md records "cAdvisor uses image label (not name) for containerd-snapshotter environments — PromQL filter adjusted post-verification." This is contradicted by the actual dashboard JSON. Resolution: use `name` label (matching the working dashboard) but apply a `name!=""` guard to exclude system containers. The alert rule should match the working dashboard pattern.

### Pattern 3: Data Array Query Chain (A → B → C)

Every Grafana alert rule data array must follow this three-node pattern:

```
A: datasource query (Loki/Prometheus)     → returns time series
B: reduce expression (type: reduce)       → collapses time series to scalar per label set
C: threshold expression (type: threshold) → evaluates scalar against threshold, is the condition
```

The `condition` field in the rule must point to the threshold node (C). The `__expr__` datasource handles both B and C nodes.

### Pattern 4: Loki Query Must Use `queryType: range`

Loki does not support instant queries for alerting. The `model.queryType` must be `range` (not `instant`). The `relativeTimeRange.from` value (seconds before now) sets the log window.

### Anti-Patterns to Avoid

- **Instant Loki query:** Setting `queryType: instant` on a Loki data node — Loki rejects instant queries for alerting. Use `queryType: range`.
- **Missing `refId` in model:** Each `data` array entry's `model` object must include `refId` matching the entry's top-level `refId`, otherwise Grafana fails to resolve references.
- **Pointing `condition` at reduce node (B):** The `condition` field must reference the threshold node (C), not the reduce node. The threshold node applies the comparison.
- **Using `folder: IIoT` without matching UID:** The folder `IIoT` with `folderUid: iiot` is already provisioned by the dashboard provider. Alerting provisioning should use `folder: IIoT` (by name) — Grafana resolves the folder by name and auto-creates if absent.
- **External contact point configuration:** Adding email or webhook settings to contact points breaks the "Grafana UI only" constraint. Leave the built-in `grafana-default-email` contact point alone (no provisioning file for it needed).

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Restart counter | Custom counter from log parsing | `changes(container_start_time_seconds)` in PromQL | cAdvisor already tracks this; log-based counting is unreliable when containers restart |
| Error rate ratio | Custom log counting script | LogQL `rate({...} \| level="error" [5m])` | Loki metric queries handle windowing, per-service grouping, and rate normalisation natively |
| Alert state persistence | Custom database | Grafana's built-in alerting state machine | Grafana persists alert state in its own SQLite/Postgres database |
| Notification routing | Custom webhook | `grafana-default-email` built-in receiver | POC scope — Grafana UI display is sufficient; built-in receiver requires zero configuration |

**Key insight:** Grafana's unified alerting already provides the full pipeline from query → evaluate → pending → firing → resolved. The only deliverable is the YAML provisioning file.

---

## Common Pitfalls

### Pitfall 1: Loki Instant Query Rejection
**What goes wrong:** Alert evaluation fails with "log queries do not support instant query type" error in Grafana.
**Why it happens:** Loki's query API returns error 400 for instant queries on log streams — only metric queries (aggregations) can be instant.
**How to avoid:** Always set `queryType: range` in the Loki query model. Set `relativeTimeRange.from` to the window duration in seconds (e.g., 300 for 5 minutes).
**Warning signs:** Alert rule shows "Error" state immediately after provisioning.

### Pitfall 2: Missing `service` Label on Non-Pino Logs
**What goes wrong:** Error rate alert fires for infrastructure containers (Kafka, MongoDB, InfluxDB) that emit non-JSON logs, which Alloy cannot parse for `service`/`level` labels.
**Why it happens:** Alloy's `loki.process` pipeline extracts `service` and `level` only from pino JSON logs. Infrastructure containers emit plain text — their `service` label is empty string `""`.
**How to avoid:** Filter the LogQL stream selector to `{service=~".+"}` (non-empty service). This limits the error-rate alert to the 5 pino-instrumented app services only, which is exactly what ALRT-01 requires.
**Warning signs:** Alert fires during Kafka broker startup when it logs "ERROR" in plain text.

### Pitfall 3: `changes()` Window Too Short Misses Restarts
**What goes wrong:** A container restarts and recovers within the evaluation window, but `changes()` returns 0 because the metric gap during restart causes the sample to be absent from the window.
**Why it happens:** `changes()` requires at least 2 samples in the window. If the scrape interval (15s) and the container restart + recovery time are both within the evaluation window, the metric may have only one sample.
**How to avoid:** Use a lookback window of at least 5 minutes (`[5m]`) and set the alert `for` field to `0s` (fire immediately on first detection). The `relativeTimeRange.from` should match the lookback window: 300 seconds.
**Warning signs:** Restarts visible in dashboard but alert never fires.

### Pitfall 4: Reduce Expression on Multi-Series Produces Per-Label Alerts
**What goes wrong:** The error-rate alert fires once per service instead of a single alert.
**Why it happens:** When `sum by (service)` produces multiple series, the reduce+threshold chain creates one alert instance per series (one per service). This is correct Grafana behaviour and is actually desired for ALRT-01.
**How to avoid:** This is expected. Accept per-service alert instances — it gives operators visibility into which service is misbehaving. Each instance shows the `service` label in the alert title template.
**Warning signs:** N/A — this is correct behaviour for ALRT-01.

### Pitfall 5: `execErrState: Alerting` Hides Query Problems
**What goes wrong:** Alert fires in Error state if the datasource is down or the query fails, masking real alerts.
**Why it happens:** `execErrState: Alerting` treats query errors as firing alerts. This can cause false alerts during Loki/Prometheus restarts.
**How to avoid:** Use `execErrState: Error` for cleaner state signalling. Use `noDataState: NoData` so absent data doesn't trigger false alerts (normal during initial startup).
**Warning signs:** Alert shows "Error" state during stack startup.

### Pitfall 6: `for` Duration Shorter Than Evaluation Interval
**What goes wrong:** Alert never enters Pending state — it fires immediately.
**Why it happens:** If `for` (e.g., `1m`) is shorter than the group `interval` (e.g., `1m`), the rule may evaluate and immediately fire without a proper pending window.
**How to avoid:** Set `for` to at least 2× the evaluation interval. For 1-minute intervals: use `for: 2m` minimum. For ALRT-01 (error rate), `for: 5m` with `interval: 1m` is appropriate.
**Warning signs:** Alert immediately jumps from Normal to Firing with no Pending state visible in Grafana UI.

---

## Code Examples

Verified patterns from existing project assets and official documentation:

### LogQL Error Rate Query (ALRT-01)
```logql
# Source: log-overview.json line 199 (confirmed working in Loki 3.4.2)
# "sum by (service)" groups per service; rate normalises to per-second
sum by (service) (rate({service=~".+"} | level="error" [5m]))
```

This query returns one series per app service with a non-empty `service` label. The `{service=~".+"}` selector excludes infrastructure containers (empty service label). The `| level="error"` filter matches pino log lines where the JSON `level` field was extracted as "error".

### PromQL Container Restart Query (ALRT-02)
```promql
# Source: container-health.json line 155 (confirmed working in Phase 3)
# changes() counts resets in container_start_time_seconds within window
changes(container_start_time_seconds{name=~"iiot-.*", name!=""}[5m])
```

The `name=~"iiot-.*"` regex matches all project containers (app services, Dapr sidecars, infrastructure, observability). The `name!=""` guard excludes system cgroups with empty names. Init containers (`iiot-mongo-init`, `iiot-kafka-init`, `iiot-rule-engine-seed`) will briefly appear but typically complete before the 5-minute window closes.

### Complete Alert Rule YAML (ALRT-01 — Error Rate)
```yaml
# Source: official Grafana file-provisioning docs + confirmed Loki query pattern
apiVersion: 1
groups:
  - orgId: 1
    name: iiot-error-rate
    folder: IIoT
    interval: 1m
    rules:
      - uid: iiot-alrt-01-error-rate
        title: "High Error Rate — {{ $labels.service }}"
        condition: C
        for: 5m
        noDataState: NoData
        execErrState: Error
        annotations:
          summary: "{{ $labels.service }} error rate exceeded threshold"
          description: "Service {{ $labels.service }} error rate is {{ $values.B.Value | printf \"%.4f\" }} errors/sec. Threshold: 0.05/sec."
        labels:
          severity: warning
          phase: alerting
        data:
          - refId: A
            relativeTimeRange:
              from: 300
              to: 0
            datasourceUid: "loki"
            model:
              expr: 'sum by (service) (rate({service=~".+"} | level="error" [5m]))'
              queryType: range
              refId: A
          - refId: B
            datasourceUid: "__expr__"
            model:
              type: reduce
              reducer: last
              expression: A
              refId: B
          - refId: C
            datasourceUid: "__expr__"
            model:
              type: threshold
              expression: B
              conditions:
                - evaluator:
                    params: [0.05]
                    type: gt
                  query:
                    params: [B]
              refId: C
```

### Complete Alert Rule YAML (ALRT-02 — Container Restart)
```yaml
# Source: container-health.json restart pattern + official provisioning format
  - orgId: 1
    name: iiot-container-restarts
    folder: IIoT
    interval: 1m
    rules:
      - uid: iiot-alrt-02-restart
        title: "Container Restart Detected — {{ $labels.name }}"
        condition: C
        for: 0s
        noDataState: NoData
        execErrState: Error
        annotations:
          summary: "Container {{ $labels.name }} restarted unexpectedly"
          description: "Container {{ $labels.name }} restarted {{ $values.B.Value | printf \"%.0f\" }} time(s) in the last 5 minutes."
        labels:
          severity: critical
          phase: alerting
        data:
          - refId: A
            relativeTimeRange:
              from: 300
              to: 0
            datasourceUid: "prometheus"
            model:
              expr: 'changes(container_start_time_seconds{name=~"iiot-.*", name!=""}[5m])'
              instant: true
              intervalMs: 1000
              maxDataPoints: 43200
              refId: A
          - refId: B
            datasourceUid: "__expr__"
            model:
              type: reduce
              reducer: last
              expression: A
              refId: B
          - refId: C
            datasourceUid: "__expr__"
            model:
              type: threshold
              expression: B
              conditions:
                - evaluator:
                    params: [0]
                    type: gt
                  query:
                    params: [B]
              refId: C
```

### Notification Policy (UI-Only, No External Notifications)

The built-in `grafana-default-email` contact point requires no provisioning. Alerts route to it automatically via the default notification policy. No `policies:` YAML is needed — Grafana's default policy routes all unmatched alerts to `grafana-default-email`. The Grafana UI Alerting page shows all firing rules regardless of contact point.

If the planner wants to explicitly provision a no-op policy to document intent:
```yaml
# Optional: explicitly document no-external-notification intent
apiVersion: 1
policies:
  - orgId: 1
    receiver: grafana-default-email
    group_by: ['alertname', 'service', 'name']
    group_wait: 30s
    group_interval: 5m
    repeat_interval: 4h
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Legacy Grafana alerting (per-panel alerts) | Unified alerting (standalone rules, Alertmanager-style) | Grafana 8 (legacy deprecated), fully removed Grafana 11 | All provisioning uses unified format; no per-panel alert config |
| Promtail for log collection | Grafana Alloy | 2026-03-02 (Promtail EOL) | Already using Alloy in this project |
| `notifiers/*.yaml` provisioning format | `alerting/*.yaml` provisioning format | Grafana 9 (unified alerting) | Old `notifiers/` format does not work for unified alerting |

**Deprecated/outdated:**
- `provisioning/notifiers/*.yaml`: Legacy alerting contact points format — does not apply to Grafana 11+/unified alerting.
- Per-panel alert threshold settings in dashboard JSON: Removed in unified alerting — only `provisioning/alerting/` files matter.

---

## Open Questions

1. **`name` vs `image` label for cAdvisor in ALRT-02**
   - What we know: The CONTEXT.md says "use `image` label per Phase 3 cAdvisor discovery pattern". The Phase 3 container-health dashboard JSON uses `name` label (23 occurrences, zero `image`). The SUMMARY.md says "cAdvisor uses image label (not name) for containerd-snapshotter environments — PromQL filter adjusted post-verification" — but this is contradicted by the actual file.
   - What's unclear: Whether the "fix" commit `50d68b0` actually switched to `image` label or used a different approach. The current JSON on disk uses `name`.
   - Recommendation: Use `name` label in the alert rule to match the working dashboard. The planner should verify against the running environment at verification time. If `name` returns no data, switch to `image=~".*iiot-.*"` or `container_label_com_docker_compose_service=~".+"`.

2. **Init container filtering in ALRT-02**
   - What we know: `iiot-mongo-init`, `iiot-kafka-init`, `iiot-rule-engine-seed` are init containers that exit by design. CONTEXT.md says to exclude them.
   - What's unclear: Whether cAdvisor labels them with `name=~"iiot-.*-init"` or `iiot-rule-engine-seed`.
   - Recommendation: Add `name!~".*init.*|.*seed.*"` to the PromQL selector, or use a positive whitelist regex for known long-running containers.

3. **Grafana folder auto-creation for alert rules**
   - What we know: Alert rules specify `folder: IIoT`. Official docs say Grafana "creates the folder if it doesn't exist." The `IIoT` folder already exists (created by dashboard provisioning).
   - What's unclear: Whether `folderUid` should also be specified in the alerting YAML for consistency.
   - Recommendation: Use `folder: IIoT` only (by name). The existing folder UID is `iiot` — specifying it in the alerting YAML is optional but harmless.

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | None configured (no test runner in project) |
| Config file | none |
| Quick run command | `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules` |
| Full suite command | `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules \| grep -c '"uid"'` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| ALRT-01 | Alert rule exists with Loki datasource and level="error" query | smoke | `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules \| grep iiot-alrt-01` | ❌ Wave 0 |
| ALRT-01 | Alert rule appears in Grafana Alerting UI | manual | Navigate to Grafana > Alerting > Alert rules | n/a |
| ALRT-02 | Alert rule exists with Prometheus datasource and changes() query | smoke | `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules \| grep iiot-alrt-02` | ❌ Wave 0 |
| ALRT-02 | Alert fires when container restarts | manual | `docker restart iiot-api` then watch Grafana Alerting page | n/a |
| Both | Rules survive container recreation | smoke | `docker compose down -v && docker compose up -d && sleep 30 && docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules \| grep iiot-alrt` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules 2>/dev/null | grep -c '"uid"'`
- **Per wave merge:** Full smoke check above
- **Phase gate:** Both alert rules visible in Grafana UI + restart test passes before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `observability/grafana/provisioning/alerting/rules.yaml` — covers ALRT-01, ALRT-02 (main deliverable)
- [ ] Smoke test commands above require running Grafana stack

*(No test framework gaps — project has no test runner; smoke tests use Grafana API)*

---

## Sources

### Primary (HIGH confidence)

- Official Grafana file-provisioning docs: https://grafana.com/docs/grafana/latest/alerting/set-up/provision-alerting-resources/file-provisioning/ — alert rule YAML schema, `for` field, noDataState/execErrState options
- `observability/grafana/provisioning/dashboards/json/container-health.json` — confirmed working `changes(container_start_time_seconds{name=~"iiot-.*"})` PromQL queries
- `observability/grafana/provisioning/dashboards/json/log-overview.json` — confirmed working LogQL `sum by (service) (rate({service=~"$service"} | level="error" [$__interval]))` pattern
- `observability/alloy/config.alloy` — confirms `service` and `level` are the Loki labels extracted from pino JSON; `{service=~".+"}` excludes non-pino containers
- `observability/prometheus/prometheus.yaml` — confirms Prometheus scrapes cAdvisor at `cadvisor:8080`

### Secondary (MEDIUM confidence)

- Grafana provisioning-alerting-examples repository structure: https://github.com/grafana/provisioning-alerting-examples — confirmed `provisioning/alerting/*.yaml` directory pattern
- DeepWiki config-files structure: https://deepwiki.com/grafana/provisioning-alerting-examples/2.1-configuration-setup — alert_rules.yaml, notification_policies.yaml file names
- oneuptime.com Loki alert guide (2026-01-21): confirmed `queryType: range` requirement for Loki, reduce+threshold pattern, `$A / $B` math expression approach
- Grafana forum on default contact point: `grafana-default-email` is built-in default receiver

### Tertiary (LOW confidence)

- `container_label_restartcount` label approach mentioned in github.com/google/cadvisor/issues/3355 — not used; `changes()` approach preferred (simpler, already proven)
- WebSearch finding that `container_start_time_seconds` with `delta()` or `changes()` is the standard Docker restart detection pattern

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all components already deployed and working; no new dependencies
- Architecture: HIGH — provisioning directory pattern matches existing project; single new file
- LogQL query: HIGH — exact pattern from working log-overview dashboard; same Loki label structure
- PromQL query: HIGH — exact query from working container-health dashboard
- Alert YAML schema: MEDIUM — `data` array with reduce+threshold pattern confirmed from multiple sources; exact `model` field spelling requires verification at runtime (recommend create-in-UI-then-export if YAML fails to load)
- Pitfalls: HIGH — derived from Phase 3 experience (Loki 3.x compatibility, cAdvisor labels) and official docs

**Research date:** 2026-03-05
**Valid until:** 2026-06-05 (Grafana provisioning format is stable; 90-day validity)
