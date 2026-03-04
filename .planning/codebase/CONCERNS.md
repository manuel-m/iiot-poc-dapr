# Codebase Concerns

**Analysis Date:** 2026-03-04

## Tech Debt

**No Testing Infrastructure:**
- Issue: Zero test configuration (no jest.config, vitest.config, mocha, etc.). No test files exist in codebase.
- Files: All service files lack test coverage
- Impact: High risk of regressions when modifying business logic, rule evaluation, sensor data processing, or alert generation. Changes to critical paths like `rule-engine/src/evaluator.js` have no safety net.
- Fix approach: Install Jest or Vitest, establish unit test suite for each service, create integration tests for Dapr pub/sub flows, add E2E tests for sensor→alert pipeline.

**Hardcoded Credentials in Source Code:**
- Issue: Default credentials exposed in source code files
- Files:
  - `consumer/index.js` line 9: `INFLUX_TOKEN` hardcoded as "my-super-secret-token"
  - `api/src/routes/sensors.js` line 9: `INFLUX_TOKEN` hardcoded as "my-super-secret-token"
  - `docker-compose.yaml` lines 40, 37-39: InfluxDB token, MongoDB credentials not in secrets
- Impact: Production secrets would be committed to git. Kafka connections are plaintext (no encryption). If repo is public or cloned, credentials are exposed.
- Fix approach: Move all credentials to `.env` files (add to .gitignore if not present), use only environment variables in code, implement HashiCorp Vault or AWS Secrets Manager for production.

**Inconsistent Error Handling:**
- Issue: Errors handled differently across services. Some errors silently logged, others exit process, some ignored entirely.
- Files:
  - `opcua-gateway/src/index.js` line 176: Error caught but startup doesn't fail
  - `api/src/ws/handler.js` line 22: Empty catch block `catch {}` silently swallows errors
  - `rule-engine/src/ruleLoader.js` line 39: Change stream error handler missing
  - `consumer/index.js` line 79: 500 response but doesn't re-throw to verify delivery
- Impact: Silent failures in message processing, undetected WebSocket message corruption, rule engine change stream crashes silently. Dapr subscribers return success even on error (line 77-80 consumer, line 74-75 rule-engine use res.json({ status: "SUCCESS" }) even after errors).
- Fix approach: Implement structured error logging with context, ensure Dapr handlers return error responses when processing fails, add change stream error handlers, implement circuit breaker pattern for external service calls.

**No Input Validation:**
- Issue: User inputs accepted without validation
- Files:
  - `api/src/routes/rules.js` line 27: POST body fields not validated (ruleId, condition, operator could be malformed)
  - `api/src/routes/alerts.js` line 31: limit parsed but not bounded (could request millions of records)
  - `rule-engine/src/evaluator.js` line 13: operator lookup doesn't validate, proceeds with undefined comparator
- Impact: Invalid rules crash evaluator, unbounded queries exhaust InfluxDB, malformed operators silently fail. DoS via enormous limit values.
- Fix approach: Add input validation middleware (joi, zod, or express-validator), enforce bounds on pagination, validate rule structure before storage, test with malicious inputs.

**Silent Failures in Dapr Message Processing:**
- Issue: Dapr pub/sub handlers always return 200 even on error
- Files:
  - `consumer/index.js` lines 62-82: Errors logged but 500 response sent, yet continues normal flow
  - `rule-engine/src/index.js` lines 35-79: Exceptions caught but still returns SUCCESS (line 74)
  - `api/src/index.js` lines 62-73: No error handler for broadcast failures
- Impact: Failed sensor ingestion goes undetected (messages appear processed to Kafka but lost), alerts don't trigger but system reports success. If InfluxDB is down, data loss occurs silently.
- Fix approach: Return error responses to Dapr when processing fails, implement message dead-letter queue, add monitoring/alerting on processing errors, ensure idempotent handlers for retries.

## Security Considerations

**No Authentication/Authorization:**
- Risk: All APIs (`/api/alerts`, `/api/rules`, `/api/sensors`, `/api/machines`) are public. Any client can modify alerts, create rules, or shelve critical alarms.
- Files: `api/src/routes/*.js` - no auth middleware in any route
- Current mitigation: None. System assumes network isolation.
- Recommendations:
  - Add JWT or API key authentication to all routes
  - Implement role-based access control (RBAC) for operator vs. admin actions
  - Protect critical operations like alert shelving and rule modification
  - Use HTTPS in production (currently only HTTP)

**OPC UA Server Without Security:**
- Risk: OPC UA client connects with SecurityPolicy.None and MessageSecurityMode.None (plaintext, no authentication)
- Files: `opcua-gateway/src/index.js` lines 62-66
- Current mitigation: Assumes internal network only
- Recommendations:
  - Enable Sign_And_Encrypt for production
  - Implement certificate-based authentication
  - Restrict OPC UA server to internal network only
  - Validate certificates in gateway client

**SQL/Flux Query Injection Risk:**
- Risk: Although Flux queries have whitelist validation, MongoDB queries have no parameterization in some places
- Files:
  - `api/src/routes/sensors.js` lines 56-72: Has safelist validation (good)
  - `api/src/routes/alerts.js` lines 23-26: Severity filter directly applied without validation
  - `rule-engine/src/evaluator.js` line 24: Message template replacement vulnerable to injection
- Current mitigation: Whitelisted values in sensor history
- Recommendations:
  - Add input sanitization for all MongoDB filters
  - Use parameterized template replacements in message strings
  - Validate severity enum values

**Exposed Health Endpoints:**
- Risk: `/health` endpoints leak internal stats (published count, error count, rule count, InfluxDB details)
- Files: `opcua-gateway/src/index.js` line 169, `consumer/index.js` line 86, `rule-engine/src/index.js` line 82
- Current mitigation: None
- Recommendations: Remove detailed stats from public health endpoints, restrict to internal monitoring only

## Performance Bottlenecks

**Unbounded Dapr Message Batch:**
- Problem: Consumer and rule-engine receive all messages, no backpressure or batching control
- Files: `consumer/index.js`, `rule-engine/src/index.js` - both handle messages one-at-a-time with no queue management
- Cause: Dapr delivers all subscribed messages without rate limiting. If Kafka publishes 1000 msgs/sec but InfluxDB write takes 10ms, queue builds infinitely.
- Improvement path:
  - Implement message buffering with bounded queue (e.g., 100-message buffer)
  - Add backpressure to Dapr (return retry status if queue full)
  - Batch InfluxDB writes (currently write-on-receive, should batch every 10-50 messages)

**No Connection Pooling:**
- Problem: Each service creates single database connection at startup
- Files: All services use single client instance (consumer, rule-engine, api all have one InfluxDB/MongoDB client)
- Cause: Under high throughput, single connection becomes bottleneck
- Improvement path: Implement connection pooling for InfluxDB and MongoDB, tune pool size based on expected QPS

**Synchronous Message Processing:**
- Problem: `rule-engine/src/index.js` lines 50-66 process alerts sequentially (await each Dapr publish)
- Files: `rule-engine/src/index.js` line 56 - `await fetch()` blocks for each alert
- Cause: If multiple alerts trigger on one reading, each Dapr publish blocks the next. If one fetch takes 100ms, 5 alerts = 500ms delay.
- Improvement path: Batch Dapr publishes, use Promise.all() instead of sequential awaits, implement async queue

**Inefficient OPC UA Discovery on Each Connection:**
- Problem: Gateway discovers all sensor nodes on startup by browsing entire address space
- Files: `opcua-gateway/src/discovery.js` lines 9-55
- Cause: Performs N+1 browse operations (30 clusters + 30 machines + 90 sensors = 150 network calls). If cluster has 100 machines, becomes very slow.
- Improvement path: Cache discovered nodes, implement incremental discovery, lazy-load machine catalog from config file instead of OPC UA browse

## Fragile Areas

**Rule Evaluation Logic:**
- Files: `rule-engine/src/evaluator.js`
- Why fragile:
  - No validation that reading has required fields (value, sensorType, etc.)
  - OPERATORS lookup silently warns and continues if operator unknown
  - Message template replacement is simple string.replace() without validation
  - No bounds checking on threshold values
  - Floating-point comparison (line 21: `comparator(reading.value, threshold)`) can be unreliable for exact equality
- Safe modification:
  - Add schema validation (joi/zod) before evaluating
  - Throw error if operator not found instead of warning
  - Use Number comparison with epsilon for floating-point, avoid eq operator
  - Add unit tests for edge cases (NaN, Infinity, negative thresholds, type mismatches)
- Test coverage: Zero - no tests exist

**Dapr Message Envelope Parsing:**
- Files: `consumer/index.js` line 65, `rule-engine/src/index.js` line 37, `api/src/index.js` lines 63-64
- Why fragile: Pattern `req.body.data || req.body` assumes Dapr always wraps in {data: {...}} but this is inconsistent
- Safe modification:
  - Define strict envelope schema
  - Log actual received envelope structure to debug inconsistencies
  - Add tests for both wrapped and unwrapped message formats
  - Validate all expected fields present in parsed data
- Test coverage: Zero

**WebSocket Broadcast with No Error Handling:**
- Files: `api/src/ws/handler.js` lines 4-9
- Why fragile:
  - Iterates clients without checking connection state, may throw on send()
  - No retry or error callback for failed sends
  - Silent empty catch in message handler (line 22) hides parsing errors
  - No connection limits, could accumulate zombie connections
- Safe modification:
  - Wrap client.send() in try-catch with individual error logging
  - Implement connection cleanup on errors
  - Add max client limit and cleanup old connections
  - Remove empty catch blocks
- Test coverage: Zero

**OPC UA Connection Recovery:**
- Files: `opcua-gateway/src/index.js` lines 68-84
- Why fragile:
  - Retry loop doesn't reconnect if connection drops after initial success
  - Session/subscription not re-created on disconnect
  - If monitored items fail silently, no recovery mechanism
  - Graceful shutdown could leave orphaned subscriptions
- Safe modification:
  - Add connection heartbeat/keepalive monitoring
  - Implement automatic reconnection on disconnect
  - Re-subscribe and re-monitor on reconnection
  - Add timeout to subscription.monitor() calls
- Test coverage: Zero

**MongoDB Connection at Startup:**
- Files: `api/src/index.js` lines 34-35, `rule-engine/src/index.js` line 92
- Why fragile:
  - If MongoDB unavailable at startup, process crashes (OK)
  - But if MongoDB connection drops later, no reconnection logic
  - Dapr subscribers don't timeout on database operations (could hang forever)
  - No connection pooling or max connection limits
- Safe modification:
  - Add connection pool with automatic reconnection
  - Set timeouts on all database operations
  - Handle transient connection failures gracefully
  - Implement circuit breaker for database access
- Test coverage: Zero

## Scaling Limits

**Single-Partition Kafka Topics:**
- Current capacity: 1 consumer per topic (due to single partition)
- Limit: Cannot scale consumer horizontally. If consumer falls behind, all downstream processing (InfluxDB, rules, alerts) queues up.
- Files: `docker-compose.yaml` lines 85-88 - topics created with `--partitions 1`
- Scaling path: Increase partitions to match expected consumer count, but requires careful key distribution to preserve ordering by sensor

**Single InfluxDB Connection for Writes:**
- Current capacity: ~100 writes/sec depending on network latency
- Limit: Single write client becomes bottleneck. Batching helps but limited by client implementation.
- Scaling path: Implement write buffering and batch commits, use InfluxDB cluster mode, implement sharding by sensor type

**Unbounded Alert Generation:**
- Current capacity: Each sensor reading evaluated against all rules of that type
- Limit: If rule threshold very wide (e.g., temperature > 0), every reading triggers alert. With 30 machines × 3 sensors × 1 reading/sec = 90 readings/sec → 90 alerts/sec if all rules trigger → MongoDB + Kafka become bottleneck
- Scaling path:
  - Implement alert deduplication/suppression (don't re-trigger within N seconds)
  - Add rate limiting per rule
  - Implement alert batching instead of per-reading alerts

**OPC UA Server Simulation:**
- Current capacity: 30 machines × 3 sensors = 90 variables updated every 2 seconds (controlled by `SIMULATION_INTERVAL_MS`)
- Limit: Subscription queue of 10 per monitored item. If gateway subscriber falls behind, items drop from queue and are lost.
- Scaling path:
  - Increase queue size
  - Add backpressure monitoring
  - Implement graceful degradation if subscriber can't keep up

## Dependencies at Risk

**node-opcua (OPC UA Library):**
- Risk: Large library with complex state machine. Security issues possible in protocol implementation.
- Impact: If vulnerability found, must patch and redeploy all gateways
- Migration plan: Monitor release notes, consider alternative libraries (python-opcua has smaller attack surface but less feature-complete)

**Dapr Sidecar Pattern Coupling:**
- Risk: All services tightly coupled to Dapr HTTP API. If Dapr has bug or downtime, all inter-service communication fails.
- Impact: Any Dapr issue (networking, state management, pub/sub) crashes entire pipeline
- Migration plan: Implement local queue fallback, direct Kafka consumer alternative, network isolation tests for Dapr unavailability

**Hardcoded Environment Variable Defaults:**
- Risk: Defaults like `localhost:8086` assume specific deployment topology
- Impact: Difficult to migrate to cloud infrastructure, requires code changes for prod configs
- Migration plan: Remove all localhost defaults, require explicit env vars, use config files for environment-specific settings

## Test Coverage Gaps

**Consumer Message Processing:**
- What's not tested: Dapr message envelope parsing, InfluxDB write failure handling, stats tracking, graceful shutdown
- Files: `consumer/index.js`
- Risk: Silent data loss if InfluxDB write fails (500 error response but stats still incremented)
- Priority: High

**Rule Engine Evaluation:**
- What's not tested: Edge cases (NaN, Infinity, type mismatches), operator validation, threshold boundary conditions, message template injection
- Files: `rule-engine/src/evaluator.js`, `rule-engine/src/ruleLoader.js`
- Risk: Invalid rule data crashes evaluator, alerts trigger on wrong thresholds, messages display corrupted
- Priority: High

**OPC UA Gateway Discovery:**
- What's not tested: Malformed address space, missing clusters/machines, disconnection during browse, retry logic
- Files: `opcua-gateway/src/discovery.js`, `opcua-gateway/src/index.js`
- Risk: If OPC UA server address space changes, discovery could fail silently or return partial results
- Priority: Medium

**API Route Input Validation:**
- What's not tested: Null/undefined fields, malformed JSON, boundary values (negative limits, empty IDs), type mismatches
- Files: `api/src/routes/*.js`
- Risk: Invalid requests cause 500 errors instead of 400 Bad Request, database operations fail with cryptic errors
- Priority: High

**WebSocket Connection Management:**
- What's not tested: Reconnection logic, message ordering, disconnection during broadcast, message corruption
- Files: `api/src/ws/handler.js`, `dashboard/src/hooks/useWebSocket.js`
- Risk: Clients disconnected silently, dashboard shows stale data, missed alerts during reconnection
- Priority: Medium

**Dapr Pub/Sub Integration:**
- What's not tested: Message delivery guarantee, order preservation, failure retry behavior, topic creation, subscription registration
- Files: All service index.js files with Dapr publish/subscribe
- Risk: Messages lost, processing duplicated on retry, subscription order changed
- Priority: High

## Missing Critical Features

**Message Dead-Letter Queue:**
- Problem: Failed messages are logged but not persisted. If processing error occurs, message is lost permanently.
- Blocks: Cannot troubleshoot missing alerts, cannot replay failed sensor readings

**Database Migration Strategy:**
- Problem: No schema versioning or migration system for MongoDB/InfluxDB changes
- Blocks: Difficult to add new fields to alerts or rules without manual intervention

**Monitoring and Observability:**
- Problem: Only basic console.log() logging, no structured logging, no metrics (Prometheus), no traces (Jaeger/OpenTelemetry)
- Blocks: Cannot diagnose performance issues in production, cannot alert on service health

**Rate Limiting:**
- Problem: APIs accept unlimited requests, no throttling
- Blocks: DoS attack possible, unbounded load on backend services

**Alert Deduplication/Suppression:**
- Problem: Same alert rule can trigger multiple times per second, flooding MongoDB and dashboards
- Blocks: Dashboard unusable if rule triggers continuously, alert fatigue

---

*Concerns audit: 2026-03-04*
