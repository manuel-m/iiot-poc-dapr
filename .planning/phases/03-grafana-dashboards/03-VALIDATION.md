---
phase: 3
slug: grafana-dashboards
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-04
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | None — manual smoke tests via curl |
| **Config file** | none — no test framework |
| **Quick run command** | `docker compose ps && curl -s http://localhost:3000/api/health` |
| **Full suite command** | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" \| jq '.dashboard.title' && curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-container-health" \| jq '.dashboard.title'` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `curl -s http://localhost:3000/api/health | jq '.database'`
- **After every plan wave:** Run full suite command (both dashboard UIDs load)
- **Before `/gsd:verify-work`:** Full suite must be green + `down -v && up` cycle passes
- **Max feedback latency:** 10 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 03-01-01 | 01 | 1 | DASH-05 | smoke | `curl -s "http://admin:admin@localhost:3000/api/datasources" \| jq '.[].uid'` | Exists (Phase 2) | ⬜ pending |
| 03-01-02 | 01 | 1 | DASH-01 | smoke | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" \| jq '.dashboard.title'` | ❌ W0 | ⬜ pending |
| 03-01-03 | 01 | 1 | AGG-02 | smoke | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-log-overview" \| jq '.dashboard.templating.list[].name'` | ❌ W0 | ⬜ pending |
| 03-01-04 | 01 | 1 | AGG-03 | smoke | Same as above — verify level variable present | ❌ W0 | ⬜ pending |
| 03-01-05 | 01 | 1 | AGG-04 | smoke | Same as above — verify search variable present | ❌ W0 | ⬜ pending |
| 03-01-06 | 01 | 1 | DASH-03 | smoke | Dashboard JSON contains level distribution panel | ❌ W0 | ⬜ pending |
| 03-01-07 | 01 | 1 | DASH-04 | smoke | Dashboard JSON contains log volume panel | ❌ W0 | ⬜ pending |
| 03-01-08 | 01 | 1 | DASH-02 | smoke | `curl -s "http://admin:admin@localhost:3000/api/dashboards/uid/iiot-container-health" \| jq '.dashboard.title'` | ❌ W0 | ⬜ pending |
| 03-01-09 | 01 | 1 | DASH-06 | integration | `docker compose down -v && docker compose up -d && sleep 10 && curl dashboards` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `observability/grafana/provisioning/dashboards/dashboards.yaml` — dashboard provider config
- [ ] `observability/grafana/provisioning/dashboards/iiot-log-overview.json` — log overview dashboard JSON
- [ ] `observability/grafana/provisioning/dashboards/iiot-container-health.json` — container health dashboard JSON

*No test framework to install — all verification via curl smoke tests against Grafana API.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Log panels render data correctly | DASH-03, DASH-04 | Visual panel rendering cannot be verified via API | Open dashboard in browser, verify panels show log data |
| Dropdown filters work interactively | AGG-02, AGG-03 | Variable selection is a UI interaction | Select service/level in dropdowns, verify panels filter |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 10s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
