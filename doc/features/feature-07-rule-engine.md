# Feature 07 — Rule Engine

## Objective

Create a dedicated Node.js service that:
1. **Subscribes** to the `sensor-data` topic via Dapr pub/sub
2. **Loads threshold rules** from MongoDB (`iiot-alerts.rules` collection)
3. **Evaluates** each incoming sensor reading against matching enabled rules
4. **Publishes triggered alerts** to the `alerts` topic via Dapr pub/sub
5. **Writes alerts** to MongoDB (`iiot-alerts.alerts` collection)

This service replaces the hardcoded threshold checks previously embedded in the consumer. Rules are configurable at runtime via the API (Feature 05) and dashboard (Feature 06).

## Prerequisites

- **Feature 01** completed (Kafka + MongoDB + Dapr operational)
- **Features 02-04** completed (sensor data flowing through Kafka)

## File Structure

```
rule-engine/
├── package.json
└── src/
    ├── index.js
    ├── ruleLoader.js
    ├── evaluator.js
    └── seed.js
```

## Rule Engine Architecture

```mermaid
graph LR
    KAFKA_IN["Kafka<br/>sensor-data"]
    DAPR_IN["Dapr Sidecar<br/>(pub/sub)"]
    ENGINE["Rule Engine<br/>(Express)"]
    MONGO["MongoDB<br/>iiot-alerts"]
    DAPR_OUT["Dapr Sidecar<br/>(pub/sub)"]
    KAFKA_OUT["Kafka<br/>alerts"]

    KAFKA_IN -->|message| DAPR_IN
    DAPR_IN -->|"POST /sensor-data"| ENGINE
    MONGO -->|"load rules<br/>+ change stream"| ENGINE
    ENGINE -->|write alert| MONGO
    ENGINE -->|"POST /v1.0/publish/<br/>sensor-pubsub/alerts"| DAPR_OUT
    DAPR_OUT -->|produce| KAFKA_OUT
```

### Alert Detection Flow

```mermaid
flowchart TD
    MSG["Receive sensor reading<br/>(Dapr pub/sub)"] --> MATCH["Find enabled rules<br/>matching sensorType"]
    MATCH --> EVAL{"Evaluate condition<br/>for each rule"}
    EVAL -->|triggered| ALERT["Create alert document"]
    EVAL -->|not triggered| DONE["Done"]
    ALERT --> WRITE["Write alert to MongoDB"]
    ALERT --> PUB["Publish alert to<br/>Dapr pub/sub (alerts topic)"]
    WRITE --> DONE
    PUB --> DONE
```

## Rule Document Schema

Rules are stored in the `iiot-alerts.rules` MongoDB collection:

```json
{
  "ruleId": "rule-temp-high",
  "name": "High Temperature Alert",
  "sensorType": "temperature",
  "condition": {
    "operator": "gt",
    "value": 85
  },
  "severity": "critical",
  "message": "Temperature exceeds {threshold} {unit}",
  "enabled": true,
  "createdAt": "2026-02-25T20:00:00.000Z",
  "updatedAt": "2026-02-25T20:00:00.000Z"
}
```

### Supported Operators

| Operator | Meaning               | Example              |
|----------|-----------------------|----------------------|
| `gt`     | Greater than          | value > 85           |
| `gte`    | Greater than or equal | value >= 85          |
| `lt`     | Less than             | value < 1.0          |
| `lte`    | Less than or equal    | value <= 1.0         |
| `eq`     | Equal to              | value === 5          |


> No `kafkajs` or `mqtt` dependency — all messaging goes through Dapr.

## Default Rule Seeding

The `seed.js` script populates MongoDB with default threshold rules. It runs as a one-shot Docker Compose service (`rule-engine-seed`) before the rule engine starts.

### Default Rules

| Rule ID | Sensor Type | Condition | Severity |
|---|---|---|---|
| `rule-temp-high` | temperature | `> 85 °C` | critical |
| `rule-pressure-high` | pressure | `> 11 bar` | critical |
| `rule-vibration-high` | vibration | `> 6 mm/s` | warning |

### Seed Behavior

- Uses `updateOne` with `$setOnInsert` and `upsert: true` — safe to re-run without overwriting manual edits.
- Matches on `ruleId`, so existing rules with the same ID are left unchanged.

### Docker Compose

```yaml
  rule-engine-seed:
    build: ./rule-engine
    container_name: iiot-rule-engine-seed
    depends_on:
      mongodb:
        condition: service_healthy
    environment:
      MONGO_URL: "mongodb://mongodb:27017"
      MONGO_DB: "iiot-alerts"
    command: ["node", "src/seed.js"]
    restart: "no"
```

The rule-engine service depends on `rule-engine-seed` with `condition: service_completed_successfully`, ensuring rules are seeded before the engine starts evaluating.

## Implementation Notes

- **CloudEvents unwrapping**: Dapr wraps pub/sub payloads in a CloudEvents envelope. The handler uses `req.body.data || req.body` to support both wrapped and raw formats.
- **JSON parsing**: Uses `express.json({ type: "*/*" })` to accept Dapr's `application/cloudevents+json` content type.
- **Dapr acknowledgment**: Returns `{ status: "SUCCESS" }` (Dapr requires this exact value to acknowledge message processing).

## Test / Verification


### Verify rules in MongoDB

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval '
  db.rules.find().pretty()
'
```

> 3 rule documents should appear with the schema described above.

### Start the rule engine

```bash
cd rule-engine
npm start
```

Expected output:

```
Rules reloaded: 3 active rules
Rule loader initialized (3 rules loaded)
Rule Engine listening on port 3003
  MongoDB: mongodb://localhost:27017/iiot-alerts
  Dapr sidecar: http://localhost:3500
  Rules loaded: 3
--- Rule Engine active, waiting for sensor data ---
```

### Verify alerts in MongoDB

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval '
  db.alerts.find().sort({ timestamp: -1 }).limit(3).pretty()
'
```

> Alerts with `ruleId`, `severity`, `message`, and `acknowledged: false` should appear.

### Verify dynamic rule reload

Update a rule threshold via the API (Feature 05) or directly:

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval '
  db.rules.updateOne(
    { ruleId: "rule-temp-high" },
    { $set: { "condition.value": 95 } }
  )
'
```

> The rule engine should log:

```
Rules collection changed — reloading...
Rules reloaded: 3 active rules
```

Alerts will now only trigger for temperature readings above 95°C.

### Verify health endpoint

```bash
curl http://localhost:3003/health | jq
```

> Should show loaded rules count and processing stats.
