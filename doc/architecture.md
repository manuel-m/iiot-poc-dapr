# Architecture

## Overview

IIoT (Industrial IoT) proof-of-concept: an event-driven sensor data pipeline.
A simulator publishes synthetic sensor readings over MQTT. A Dapr-mediated bridge relays them to Kafka, where three independent consumers fan out the data to time-series storage, a rule engine, and a real-time WebSocket API serving a React dashboard.

### Tech Stack

| Layer | Technology |
|---|---|
| Messaging | Mosquitto (MQTT), Apache Kafka (KRaft) |
| Abstraction | Dapr sidecars (pub/sub + input binding) |
| Storage | InfluxDB (time-series), MongoDB (alerts + rules) |
| Application | Node.js, Express.js |
| Frontend | React, Vite, Recharts, Nginx |
| Orchestration | Docker Compose |

---

## System Overview

```mermaid
graph TB
    subgraph External
        SIM["Simulator<br/>(MQTT client)"]
        BROWSER["Browser<br/>:5173"]
    end

    subgraph Infrastructure
        MQTT["Mosquitto<br/>:1883"]
        KAFKA["Kafka (KRaft)<br/>:9092"]
        INFLUX["InfluxDB<br/>:8086"]
        MONGO["MongoDB<br/>:27017"]
    end

    subgraph Application Services
        BRIDGE["Bridge<br/>:3000"]
        CONSUMER["Consumer<br/>:3001"]
        API["API<br/>:3002"]
        RULE["Rule Engine<br/>:3003"]
        DASH["Dashboard<br/>(Nginx :80)"]
    end

    SIM -->|MQTT publish| MQTT
    MQTT -->|Dapr binding| BRIDGE
    BRIDGE -->|Dapr pub/sub| KAFKA
    KAFKA -->|subscribe| CONSUMER
    KAFKA -->|subscribe| RULE
    KAFKA -->|subscribe| API
    CONSUMER -->|write| INFLUX
    RULE -->|read rules / write alerts| MONGO
    RULE -->|publish alerts| KAFKA
    API -->|query| INFLUX
    API -->|query| MONGO
    BROWSER -->|HTTP / WebSocket| DASH
    DASH -->|reverse proxy /api, /ws| API
```

---

## Sensor Data Pipeline

End-to-end trace of a single sensor reading from generation to dashboard display.

```mermaid
sequenceDiagram
    participant SIM as Simulator
    participant MQTT as Mosquitto
    participant BD as Bridge + Dapr
    participant KFK as Kafka
    participant CON as Consumer
    participant IDB as InfluxDB
    participant RE as Rule Engine
    participant MDB as MongoDB
    participant API as API Server
    participant WS as WebSocket
    participant UI as Dashboard

    SIM->>MQTT: publish sensors/factory-1/temperature
    MQTT->>BD: Dapr MQTT input binding
    BD->>KFK: Dapr pub/sub → sensor-data topic

    par Fan-out from Kafka
        KFK->>CON: sensor-data message
        CON->>IDB: write Point(sensor_reading)
    and
        KFK->>RE: sensor-data message
        RE->>RE: evaluate rules
    and
        KFK->>API: sensor-data message
        API->>WS: broadcast sensor:data
        WS->>UI: JSON frame
    end

    opt Rule triggered
        RE->>MDB: insert alert document
        RE->>KFK: publish → alerts topic
        KFK->>API: alerts message
        API->>WS: broadcast sensor:alert
        WS->>UI: JSON frame
    end
```

---

## Alert Flow

```mermaid
flowchart LR
    KFK_IN["Kafka<br/>sensor-data"] --> DAPR_IN["Dapr Sidecar"]
    DAPR_IN -->|"POST /sensor-data"| RE["Rule Engine"]
    MONGO_R[("MongoDB<br/>rules")] -->|load + change stream| RE

    RE --> EVAL{matches rule?}
    EVAL -->|no| DROP[discard]
    EVAL -->|yes| ALERT["Build alert"]

    ALERT --> MONGO_A[("MongoDB<br/>alerts")]
    ALERT --> DAPR_OUT["Dapr Sidecar"]
    DAPR_OUT --> KFK_OUT["Kafka<br/>alerts"]
    KFK_OUT --> API["API Server"]
    API -->|"WebSocket<br/>sensor:alert"| DASH["Dashboard"]
```

---

## Startup Dependencies

Derived from `docker-compose.yaml` `depends_on` conditions.

```mermaid
graph LR
    MQTT["mosquitto"]
    KFK["kafka"]
    IDB["influxdb"]
    MDB["mongodb"]

    MDB -->|started| MONGO_INIT["mongo-init<br/>(one-shot)"]
    KFK -->|healthy| KFK_INIT["kafka-init<br/>(one-shot)"]

    MQTT -->|started| BRIDGE["bridge"]
    KFK -->|healthy| BRIDGE

    KFK -->|healthy| CONSUMER["consumer"]
    IDB -->|started| CONSUMER

    KFK -->|healthy| API["api"]
    IDB -->|started| API
    MDB -->|healthy| API

    MDB -->|healthy| SEED["rule-engine-seed<br/>(one-shot)"]
    SEED -->|completed| RULE["rule-engine"]
    KFK -->|healthy| RULE
    MDB -->|healthy| RULE

    API --> DASH["dashboard"]

    BRIDGE --> BD["bridge-dapr"]
    CONSUMER --> CD["consumer-dapr"]
    API --> AD["api-dapr"]
    RULE --> RD["rule-engine-dapr"]
```

---

## Dapr Sidecar Pattern

Every application service runs alongside a Dapr sidecar container that shares its network namespace (`network_mode: "service:<app>"`). The app communicates with Dapr on `localhost:3500`; Dapr handles the underlying infrastructure protocol (MQTT, Kafka).

```mermaid
graph LR
    subgraph Shared Network Namespace
        APP["App Container<br/>(:3000-3003)"]
        DAPR["Dapr Sidecar<br/>(:3500)"]
    end

    APP <-->|localhost| DAPR
    DAPR <-->|tcp| INFRA["Kafka / MQTT"]
```

### Sidecar Configuration

| App ID | App Port | Dapr Components Used |
|---|---|---|
| `bridge` | 3000 | `mqtt-sensor-binding` (input binding), `sensor-pubsub` (publish) |
| `consumer` | 3001 | `sensor-pubsub` (subscribe: sensor-data) |
| `api` | 3002 | `sensor-pubsub` (subscribe: sensor-data, alerts) |
| `rule-engine` | 3003 | `sensor-pubsub` (subscribe: sensor-data, publish: alerts) |

### Dapr Components

**mqtt-sensor-binding** (`bindings.mqtt3`) — scoped to `bridge` only:
- Broker: `tcp://mosquitto:1883`
- Topic: `sensors/#`

**sensor-pubsub** (`pubsub.kafka`) — available to all sidecars:
- Broker: `kafka:9092`
- Auth: none

---

## Kafka Topic Topology

```mermaid
graph LR
    BRIDGE["Bridge"] -->|produce| SD["sensor-data"]
    SD -->|consume| CONSUMER["Consumer"]
    SD -->|consume| RULE["Rule Engine"]
    SD -->|consume| API["API"]

    RULE -->|produce| AL["alerts"]
    AL -->|consume| API
```

| Topic | Partitions | Producers | Consumers |
|---|---|---|---|
| `sensor-data` | 1 | bridge | consumer, rule-engine, api |
| `alerts` | 1 | rule-engine | api |

---

## Database Schemas

### InfluxDB

| Field | Type | Description |
|---|---|---|
| **Bucket** | | `sensors` |
| **Measurement** | | `sensor_reading` |
| Tag: `factory` | string | Factory identifier (e.g. `factory-1`) |
| Tag: `sensor_type` | string | `temperature`, `pressure`, `vibration` |
| Tag: `sensor_id` | string | e.g. `factory-1-temperature-01` |
| Field: `value` | float | Sensor reading value |
| Field: `is_anomaly` | boolean | Whether reading was anomalous |

### MongoDB (`iiot-alerts` database)

**`rules` collection:**

```json
{
  "ruleId": "rule-temp-high",
  "name": "High Temperature Alert",
  "sensorType": "temperature",
  "condition": { "operator": "gt", "value": 85 },
  "severity": "critical",
  "message": "Temperature exceeds {threshold} {unit}",
  "enabled": true,
  "createdAt": "2026-02-25T...",
  "updatedAt": "2026-02-25T..."
}
```

Operators: `gt`, `gte`, `lt`, `lte`, `eq`

**`alerts` collection:**

```json
{
  "ruleId": "rule-temp-high",
  "sensorId": "factory-1-temperature-01",
  "factoryId": "factory-1",
  "type": "temperature",
  "value": 95.5,
  "unit": "°C",
  "threshold": 85,
  "severity": "critical",
  "message": "Temperature exceeds 85 °C",
  "timestamp": "2026-02-25T...",
  "createdAt": "2026-02-25T...",
  "acknowledged": false
}
```

Indexes: `timestamp` (desc), compound `severity` + `acknowledged`.

---

## Docker Compose Services

| # | Service | Image / Build | Container | Port | Role |
|---|---|---|---|---|---|
| 1 | `mosquitto` | eclipse-mosquitto:2 | iiot-mosquitto | 1883 | MQTT broker |
| 2 | `kafka` | apache/kafka:3.7.0 | iiot-kafka | 9092 | Event bus (KRaft) |
| 3 | `influxdb` | influxdb:2 | iiot-influxdb | 8086 | Time-series DB |
| 4 | `mongodb` | mongo:7 | iiot-mongodb | 27017 | Document DB (replica set) |
| 5 | `mongo-init` | mongo:7 | iiot-mongo-init | — | Init rs0 (one-shot) |
| 6 | `kafka-init` | apache/kafka:3.7.0 | iiot-kafka-init | — | Create topics (one-shot) |
| 7 | `bridge` | ./bridge | iiot-bridge | 3000 | MQTT → Kafka relay |
| 8 | `bridge-dapr` | daprio/daprd:1.16.9 | iiot-bridge-dapr | 3500 | Dapr sidecar |
| 9 | `consumer` | ./consumer | iiot-consumer | 3001 | Kafka → InfluxDB writer |
| 10 | `consumer-dapr` | daprio/daprd:1.16.9 | iiot-consumer-dapr | 3500 | Dapr sidecar |
| 11 | `api` | ./api | iiot-api | 3002 | REST + WebSocket server |
| 12 | `api-dapr` | daprio/daprd:1.16.9 | iiot-api-dapr | 3500 | Dapr sidecar |
| 13 | `dashboard` | ./dashboard | iiot-dashboard | 5173→80 | React UI (Nginx) |
| 14 | `rule-engine-seed` | ./rule-engine | iiot-rule-engine-seed | — | Seed default rules (one-shot) |
| 15 | `rule-engine` | ./rule-engine | iiot-rule-engine | 3003 | Alert rule evaluator |
| 16 | `rule-engine-dapr` | daprio/daprd:1.16.9 | iiot-rule-engine-dapr | 3500 | Dapr sidecar |

Named volumes: `mosquitto-data`, `mosquitto-log`, `influxdb-data`, `kafka-data`, `mongodb-data`.

---

## Environment Variables

| Variable | Default | Services |
|---|---|---|
| `MQTT_BROKER` | `mqtt://localhost:1883` | simulator |
| `FACTORY_ID` | `factory-1` | simulator |
| `INTERVAL_MS` | `2000` | simulator |
| `APP_PORT` | `3000` / `3001` / `3003` | bridge, consumer, rule-engine |
| `PORT` | `3002` | api |
| `DAPR_HTTP_PORT` | `3500` | bridge, rule-engine |
| `INFLUX_URL` | `http://influxdb:8086` | consumer, api |
| `INFLUX_TOKEN` | `my-super-secret-token` | consumer, api |
| `INFLUX_ORG` | `iiot-poc` | consumer, api |
| `INFLUX_BUCKET` | `sensors` | consumer, api |
| `MONGO_URL` | `mongodb://mongodb:27017` | api, rule-engine, rule-engine-seed |
| `MONGO_DB` | `iiot-alerts` | api, rule-engine, rule-engine-seed |

---

## Design Patterns

**Dapr CloudEvents unwrapping** — Dapr wraps pub/sub payloads in a CloudEvents envelope with the original data in a `data` field. All subscribers use `req.body.data || req.body` to handle both wrapped and unwrapped formats, and `express.json({ type: "*/*" })` to accept the `application/cloudevents+json` content type.

**MongoDB Change Streams** — The rule engine watches the `rules` collection via a Change Stream, so rule updates from the API/dashboard take effect immediately without restarting the service.

**Sidecar network sharing** — Each Dapr sidecar uses `network_mode: "service:<app>"` to share the app's network namespace, allowing app ↔ sidecar communication on `localhost`.
