---
phase: 01
slug: structured-logging
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-04
---

# Phase 01 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | None — grep-based and docker-logs-based validation |
| **Config file** | None — Wave 0 creates check script |
| **Quick run command** | `grep -rn "console\." consumer/ api/src/ rule-engine/src/ opcua-server/src/ opcua-gateway/src/ --include="*.js" \| grep -v node_modules` |
| **Full suite command** | `docker compose logs --no-log-prefix --tail=20 api consumer rule-engine opcua-gateway opcua-server \| head -50` |
| **Estimated runtime** | ~5 seconds (grep), ~30 seconds (docker compose logs with stack running) |

---

## Sampling Rate

- **After every task commit:** Run quick grep command (zero output = pass)
- **After every plan wave:** Run full docker compose logs inspection
- **Before `/gsd:verify-work`:** All 5 services show NDJSON with `level`, `time`, `service`, `msg`
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 01-01-01 | 01 | 1 | LOG-01 | smoke | `grep -rn "console\." {service}/src/ --include="*.js"` | ✅ (grep) | ⬜ pending |
| 01-01-02 | 01 | 1 | LOG-02 | smoke | `docker compose logs --no-log-prefix --tail=5 {service} \| node -e "..."` | ❌ W0 | ⬜ pending |
| 01-01-03 | 01 | 1 | LOG-03 | lint | `grep -rn "console\." consumer/ api/src/ rule-engine/src/ opcua-server/src/ opcua-gateway/src/ --include="*.js" \| grep -v node_modules` | ✅ (grep) | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `scripts/check-no-console.sh` — grep-based check for remaining console.* calls
- [ ] No test framework install needed — bash + grep + node one-liners only

*Existing infrastructure (grep, docker compose logs) covers all phase requirements.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Existing service behavior unchanged | LOG-01 | Requires running full stack and exercising HTTP/Kafka/DB paths | 1. `make up` 2. Verify API responds on :3002 3. Check InfluxDB writes via consumer 4. Check MongoDB alerts via rule-engine |
| NDJSON format in docker compose logs | LOG-02 | Requires running stack | 1. `docker compose logs --tail=10 api` 2. Verify each line is valid JSON with level, time, service, msg |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
