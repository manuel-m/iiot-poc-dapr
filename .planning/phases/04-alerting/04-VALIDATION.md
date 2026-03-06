---
phase: 4
slug: alerting
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-05
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | None — smoke tests via Grafana HTTP API |
| **Config file** | none |
| **Quick run command** | `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules 2>/dev/null \| grep -c '"uid"'` |
| **Full suite command** | `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules 2>/dev/null \| grep -c 'iiot-alrt'` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run quick run command — verify alert rule count
- **After every plan wave:** Run full suite command — verify both iiot-alrt rules present
- **Before `/gsd:verify-work`:** Full suite must show 2 alert rules + manual UI check
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 04-01-01 | 01 | 1 | ALRT-01, ALRT-02 | smoke | `docker compose exec grafana wget -qO- http://localhost:3000/api/v1/provisioning/alert-rules \| grep -c 'iiot-alrt'` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `observability/grafana/provisioning/alerting/rules.yaml` — main deliverable covering ALRT-01, ALRT-02

*No test framework to install — smoke tests use Grafana HTTP API via docker compose exec.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Alert rules visible in Grafana Alerting UI | ALRT-01, ALRT-02 | Requires visual confirmation in browser | Navigate to http://localhost:3000 > Alerting > Alert rules — verify both rules appear |
| Alert fires on container restart | ALRT-02 | Requires container restart + wait for evaluation | Run `docker restart iiot-api`, wait 2 minutes, check Grafana Alerting page for firing alert |
| Rules survive container recreation | ALRT-01, ALRT-02 | Requires full stack restart cycle | Run `docker compose down -v && docker compose up -d`, wait 30s, verify alert rules still present |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
