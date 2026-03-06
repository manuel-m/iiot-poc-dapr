# Architecture

## Overview

IIoT (Industrial IoT) proof-of-concept: an event-driven sensor data pipeline.
An OPC UA server exposes a structured information model of a simulated factory (30 machines across 3 clusters). An OPC UA Gateway subscribes to the server via MonitoredItems and publishes sensor data to Kafka. Three independent consumers fan out the data to time-series storage, a rule engine, and a real-time WebSocket API serving a React dashboard with SCADA-inspired views.

### Tech Stack

| Layer | Technology |
|---|---|
| OPC UA | node-opcua (server), node-opcua-client (gateway) |
| Command/Control | Mosquitto (MQTT broker) |
| Messaging | Apache Kafka (KRaft) |
| Abstraction | Dapr sidecars (pub/sub) |
| Storage | InfluxDB (time-series), MongoDB (alerts + rules) |
| Application | Node.js, Express.js |
| Frontend | React, Vite, Recharts, Nginx |
| Structured Logging | pino (NDJSON to stdout) |
| Log Aggregation | Loki, Grafana Alloy |
| Metrics | Prometheus, cAdvisor, Node Exporter |
| Dashboards & Alerts | Grafana |
| Orchestration | Docker Compose |

---

## System Overview

```mermaid
graph TB
    subgraph External
        BROWSER["Browser<br/>:5173"]
    end

    subgraph Infrastructure
        KAFKA["Kafka (KRaft)<br/>:9092"]
        INFLUX["InfluxDB<br/>:8086"]
        MONGO["MongoDB<br/>:27017"]
        MQTT["Mosquitto<br/>:1883"]
    end

    subgraph OPC UA
        OPCUA_SRV["OPC UA Server<br/>:4840"]
        OPCUA_GW["OPC UA Gateway<br/>:3004"]
    end

    subgraph Application Services
        CONSUMER["Consumer<br/>:3001"]
        API["API<br/>:3002"]
        RULE["Rule Engine<br/>:3003"]
        DASH["Dashboard<br/>(Nginx :80)"]
    end

    OPCUA_SRV -->|MonitoredItems| OPCUA_GW
    OPCUA_GW -->|Dapr pub/sub| KAFKA
    KAFKA -->|subscribe| CONSUMER
    KAFKA -->|subscribe| RULE
    KAFKA -->|subscribe| API
    CONSUMER -->|write| INFLUX
    RULE -->|read rules / write alerts| MONGO
    RULE -->|publish alerts| KAFKA
    API -->|query| INFLUX
    API -->|query| MONGO
    API -->|"MQTT commands"| MQTT
    MQTT -->|"start/stop"| OPCUA_SRV
    BROWSER -->|HTTP / WebSocket| DASH
    DASH -->|reverse proxy /api, /ws| API
```

---

## Sensor Data Pipeline

End-to-end trace of a single sensor reading from generation to dashboard display.

```mermaid
sequenceDiagram
    participant OPCUA as OPC UA Server
    participant GW as OPC UA Gateway
    participant KFK as Kafka
    participant CON as Consumer
    participant IDB as InfluxDB
    participant RE as Rule Engine
    participant MDB as MongoDB
    participant API as API Server
    participant WS as WebSocket
    participant UI as Dashboard

    OPCUA-->>GW: MonitoredItem DataValue change
    GW->>KFK: Dapr pub/sub → sensor-data topic

    par Fan-out from Kafka
        KFK->>CON: sensor-data message
        CON->>IDB: write Point (+ node_id, quality_code, source tags)
    and
        KFK->>RE: sensor-data message
        RE->>RE: evaluate rules
    and
        KFK->>API: sensor-data message
        API->>WS: broadcast sensor:data
        WS->>UI: JSON frame
    end

    opt Rule triggered
        RE->>MDB: insert alert (+ nodeId, qualityCode, source)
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

## Machine Command Flow (MQTT)

The dashboard can start/stop individual machines via MQTT:

```mermaid
sequenceDiagram
    participant UI as Dashboard
    participant API as API Server
    participant MQTT as Mosquitto
    participant SRV as OPC UA Server

    UI->>API: POST /api/machines/:id/start
    API->>MQTT: publish factory/commands/{machineId}
    MQTT->>SRV: {command: "start"}
    SRV->>SRV: startMachineSimulation(machineId)
    SRV->>MQTT: publish factory/status/{machineId}
```

Each machine runs its own `setInterval` for simulation. Starting/stopping a machine only affects that machine's interval.

---

## Startup Dependencies

Derived from `docker-compose.yaml` `depends_on` conditions.

```mermaid
graph LR
    KFK["kafka"]
    IDB["influxdb"]
    MDB["mongodb"]
    MQTT["mosquitto"]

    MDB -->|started| MONGO_INIT["mongo-init<br/>(one-shot)"]
    KFK -->|healthy| KFK_INIT["kafka-init<br/>(one-shot)"]

    KFK -->|healthy| CONSUMER["consumer"]
    IDB -->|started| CONSUMER

    KFK -->|healthy| API["api"]
    IDB -->|started| API
    MDB -->|healthy| API
    MQTT -->|started| API

    MDB -->|healthy| SEED["rule-engine-seed<br/>(one-shot)"]
    SEED -->|completed| RULE["rule-engine"]
    KFK -->|healthy| RULE
    MDB -->|healthy| RULE

    MQTT -->|started| OPCUA_SRV["opcua-server"]
    OPCUA_SRV -->|started| OPCUA_GW["opcua-gateway"]
    KFK -->|healthy| OPCUA_GW

    API --> DASH["dashboard"]

    CONSUMER --> CD["consumer-dapr"]
    API --> AD["api-dapr"]
    RULE --> RD["rule-engine-dapr"]
    OPCUA_GW --> OPCUA_GWD["opcua-gateway-dapr"]

    LOKI["loki"] -->|healthy| ALLOY["alloy"]
    LOKI -->|healthy| GRAFANA["grafana"]
    PROM["prometheus"] -->|started| GRAFANA
    CADVISOR["cadvisor"] -->|started| PROM
    NODE_EXP["node-exporter"] -->|started| PROM
```

---

## Dapr Sidecar Pattern

Every application service runs alongside a Dapr sidecar container that shares its network namespace (`network_mode: "service:<app>"`). The app communicates with Dapr on `localhost:3500`; Dapr handles the underlying infrastructure protocol (Kafka).

```mermaid
graph LR
    subgraph Shared Network Namespace
        APP["App Container<br/>(:3001-3004)"]
        DAPR["Dapr Sidecar<br/>(:3500)"]
    end

    APP <-->|localhost| DAPR
    DAPR <-->|tcp| INFRA["Kafka"]
```

### Sidecar Configuration

| App ID | App Port | Dapr Components Used |
|---|---|---|
| `consumer` | 3001 | `sensor-pubsub` (subscribe: sensor-data) |
| `api` | 3002 | `sensor-pubsub` (subscribe: sensor-data, alerts) |
| `rule-engine` | 3003 | `sensor-pubsub` (subscribe: sensor-data, publish: alerts) |
| `opcua-gateway` | 3004 | `sensor-pubsub` (publish: sensor-data) |

### Dapr Components

**sensor-pubsub** (`pubsub.kafka`) — available to all sidecars:
- Broker: `kafka:9092`
- Auth: none

---

## Kafka Topic Topology

```mermaid
graph LR
    OPCUA_GW["OPC UA Gateway"] -->|produce| SD["sensor-data"]
    SD -->|consume| CONSUMER["Consumer"]
    SD -->|consume| RULE["Rule Engine"]
    SD -->|consume| API["API"]

    RULE -->|produce| AL["alerts"]
    AL -->|consume| API
```

| Topic | Partitions | Producers | Consumers |
|---|---|---|---|
| `sensor-data` | 1 | opcua-gateway | consumer, rule-engine, api |
| `alerts` | 1 | rule-engine | api |

---

## Database Schemas

### InfluxDB

| Field | Type | Description |
|---|---|---|
| **Bucket** | | `sensors` |
| **Measurement** | | `sensor_reading` |
| Tag: `factory` | string | Cluster identifier (e.g. `cluster-A`) |
| Tag: `sensor_type` | string | `temperature`, `pressure`, `vibration` |
| Tag: `sensor_id` | string | e.g. `machine-001-temperature-01` |
| Tag: `node_id` | string | OPC UA NodeId (e.g. `ns=1;s=machine-001.temperature`) |
| Tag: `quality_code` | string | `Good`, `Uncertain`, `Bad` |
| Tag: `source` | string | `opcua` |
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
  "createdAt": "2026-02-27T...",
  "updatedAt": "2026-02-27T..."
}
```

Operators: `gt`, `gte`, `lt`, `lte`, `eq`

**`alerts` collection:**

```json
{
  "ruleId": "rule-temp-high",
  "sensorId": "machine-001-temperature-01",
  "factoryId": "cluster-A",
  "type": "temperature",
  "value": 95.5,
  "unit": "°C",
  "threshold": 85,
  "severity": "critical",
  "message": "Temperature exceeds 85 °C",
  "nodeId": "ns=1;s=machine-001.temperature",
  "qualityCode": "Good",
  "source": "opcua",
  "timestamp": "2026-02-27T...",
  "createdAt": "2026-02-27T...",
  "acknowledged": false,
  "shelved": false,
  "shelvedUntil": null
}
```

Indexes: `timestamp` (desc), compound `severity` + `acknowledged`.

---

## Docker Compose Services

| # | Service | Image / Build | Container | Port | Role |
|---|---|---|---|---|---|
| 1 | `kafka` | apache/kafka:3.7.0 | iiot-kafka | 9092 | Event bus (KRaft) |
| 2 | `influxdb` | influxdb:2 | iiot-influxdb | 8086 | Time-series DB |
| 3 | `mongodb` | mongo:7 | iiot-mongodb | 27017 | Document DB (replica set) |
| 4 | `mongo-init` | mongo:7 | iiot-mongo-init | — | Init rs0 (one-shot) |
| 5 | `kafka-init` | apache/kafka:3.7.0 | iiot-kafka-init | — | Create topics (one-shot) |
| 6 | `mosquitto` | eclipse-mosquitto:2 | iiot-mosquitto | 1883 | MQTT broker (machine commands) |
| 7 | `opcua-server` | ./opcua-server | iiot-opcua-server | 4840 | OPC UA server + simulation |
| 8 | `opcua-gateway` | ./opcua-gateway | iiot-opcua-gateway | 3004 | OPC UA → Kafka gateway |
| 9 | `opcua-gateway-dapr` | daprio/daprd:1.16.9 | iiot-opcua-gateway-dapr | 3500 | Dapr sidecar |
| 10 | `consumer` | ./consumer | iiot-consumer | 3001 | Kafka → InfluxDB writer |
| 11 | `consumer-dapr` | daprio/daprd:1.16.9 | iiot-consumer-dapr | 3500 | Dapr sidecar |
| 12 | `api` | ./api | iiot-api | 3002 | REST + WebSocket server |
| 13 | `api-dapr` | daprio/daprd:1.16.9 | iiot-api-dapr | 3500 | Dapr sidecar |
| 14 | `dashboard` | ./dashboard | iiot-dashboard | 5173→80 | React UI (SCADA views, Nginx) |
| 15 | `rule-engine-seed` | ./rule-engine | iiot-rule-engine-seed | — | Seed default rules (one-shot) |
| 16 | `rule-engine` | ./rule-engine | iiot-rule-engine | 3003 | Alert rule evaluator |
| 17 | `rule-engine-dapr` | daprio/daprd:1.16.9 | iiot-rule-engine-dapr | 3500 | Dapr sidecar |
| 18 | `loki` | grafana/loki:3.4.2 | iiot-loki | 3100 | Log aggregation (30-day retention) |
| 19 | `alloy` | grafana/alloy:v1.13.2 | iiot-alloy | 12345 | Docker log collector |
| 20 | `prometheus` | prom/prometheus:v3.2.1 | iiot-prometheus | 9090 | Metrics TSDB |
| 21 | `cadvisor` | gcr.io/cadvisor/cadvisor:v0.52.1 | iiot-cadvisor | 8080 | Container metrics exporter |
| 22 | `node-exporter` | prom/node-exporter:v1.9.0 | iiot-node-exporter | 9100 | Host metrics exporter |
| 23 | `grafana` | grafana/grafana:12.4.0 | iiot-grafana | 3000 | Dashboards + alerting |

Named volumes: `influxdb-data`, `kafka-data`, `mongodb-data`, `mosquitto-data`, `loki-data`, `prometheus-data`, `grafana-data`, `cadvisor-layerdb`.

---

## Environment Variables

| Variable | Default | Services |
|---|---|---|
| `APP_PORT` | `3001` / `3003` / `3004` | consumer, rule-engine, opcua-gateway |
| `PORT` | `3002` | api |
| `DAPR_HTTP_PORT` | `3500` | rule-engine, opcua-gateway |
| `INFLUX_URL` | `http://influxdb:8086` | consumer, api |
| `INFLUX_TOKEN` | `my-super-secret-token` | consumer, api |
| `INFLUX_ORG` | `iiot-poc` | consumer, api |
| `INFLUX_BUCKET` | `sensors` | consumer, api |
| `MONGO_URL` | `mongodb://mongodb:27017` | api, rule-engine, rule-engine-seed |
| `MONGO_DB` | `iiot-alerts` | api, rule-engine, rule-engine-seed |
| `OPCUA_PORT` | `4840` | opcua-server |
| `OPCUA_HOSTNAME` | `opcua-server` | opcua-server |
| `OPCUA_ENDPOINT` | `opc.tcp://opcua-server:4840/UA/IIoTServer` | opcua-gateway |
| `SIMULATION_INTERVAL_MS` | `2000` | opcua-server |
| `MQTT_BROKER_URL` | `mqtt://mosquitto:1883` | opcua-server, api |
| `PUBLISHING_INTERVAL_MS` | `1000` | opcua-gateway |
| `SAMPLING_INTERVAL_MS` | `1000` | opcua-gateway |

---

## Supervision & Observability Stack

The supervision layer adds centralized logging, metrics collection, dashboards, and alerting on top of the existing IIoT pipeline. All components are provisioned as code and start automatically with `docker compose up`.

### Observability Overview

```mermaid
graph TB
    subgraph Application Services
        OPCUA_SRV["OPC UA Server"]
        OPCUA_GW["OPC UA Gateway"]
        CONSUMER["Consumer"]
        API["API"]
        RULE["Rule Engine"]
        DASH["Dashboard (Nginx)"]
    end

    subgraph Dapr Sidecars
        D1["consumer-dapr"]
        D2["api-dapr"]
        D3["rule-engine-dapr"]
        D4["opcua-gateway-dapr"]
    end

    subgraph Infrastructure
        KAFKA["Kafka"]
        INFLUX["InfluxDB"]
        MONGO["MongoDB"]
        MQTT["Mosquitto"]
    end

    subgraph Observability Stack
        ALLOY["Grafana Alloy<br/>:12345"]
        LOKI["Loki<br/>:3100"]
        PROM["Prometheus<br/>:9090"]
        CADVISOR["cAdvisor<br/>:8080"]
        NODE_EXP["Node Exporter<br/>:9100"]
        GRAFANA["Grafana<br/>:3000"]
    end

    ALLOY -->|"Docker socket<br/>log collection"| LOKI
    CADVISOR -->|"container metrics<br/>scrape :8080"| PROM
    NODE_EXP -->|"host metrics<br/>scrape :9100"| PROM
    LOKI --> GRAFANA
    PROM --> GRAFANA
    GRAFANA -->|"alert rules"| GRAFANA
```

### Log Collection Pipeline

```mermaid
sequenceDiagram
    participant SVC as App Service (pino)
    participant DOCKER as Docker Engine
    participant ALLOY as Grafana Alloy
    participant LOKI as Loki
    participant GRAFANA as Grafana

    SVC->>DOCKER: stdout (NDJSON)
    DOCKER->>ALLOY: Docker socket (/var/run/docker.sock)
    ALLOY->>ALLOY: Extract labels (service, level)
    ALLOY->>LOKI: Push log stream
    GRAFANA->>LOKI: LogQL query
    GRAFANA->>GRAFANA: Render dashboard / evaluate alert
```

### Metrics Collection Pipeline

```mermaid
sequenceDiagram
    participant CONTAINERS as Docker Containers
    participant HOST as Linux Host
    participant CADVISOR as cAdvisor
    participant NODE_EXP as Node Exporter
    participant PROM as Prometheus
    participant GRAFANA as Grafana

    CONTAINERS->>CADVISOR: /sys/fs/cgroup, /var/run/docker.sock
    HOST->>NODE_EXP: /proc, /sys
    PROM->>CADVISOR: scrape :8080/metrics (15s)
    PROM->>NODE_EXP: scrape :9100/metrics (15s)
    GRAFANA->>PROM: PromQL query
    GRAFANA->>GRAFANA: Render dashboard / evaluate alert
```

### Observability Components

| # | Service | Image | Container | Port | Role |
|---|---|---|---|---|---|
| 18 | `loki` | grafana/loki:3.4.2 | iiot-loki | 3100 | Log aggregation (30-day retention) |
| 19 | `alloy` | grafana/alloy:v1.13.2 | iiot-alloy | 12345 | Docker log collector (replaces EOL Promtail) |
| 20 | `prometheus` | prom/prometheus:v3.2.1 | iiot-prometheus | 9090 | Metrics TSDB (cAdvisor + Node Exporter scrape) |
| 21 | `cadvisor` | gcr.io/cadvisor/cadvisor:v0.52.1 | iiot-cadvisor | 8080 | Container CPU/memory/restart metrics |
| 22 | `node-exporter` | prom/node-exporter:v1.9.0 | iiot-node-exporter | 9100 | Host CPU/memory/disk metrics |
| 23 | `grafana` | grafana/grafana:12.4.0 | iiot-grafana | 3000 | Dashboards, log exploration, alerting |

Named volumes: `loki-data`, `prometheus-data`, `grafana-data`, `cadvisor-layerdb`.

### Structured Logging

All 5 Node.js services use **pino** for structured JSON logging:

- Per-service `logger.js` singleton with string-level labels, ISO timestamps, and `service` field
- Child loggers via `logger.child({ component })` for sub-module context
- High-volume sensor data logged at `debug` level (hidden at default `info` LOG_LEVEL)
- `formatters.level` converts numeric pino levels to string labels for Loki `{level="error"}` queries

### Grafana Dashboards (Provisioned as Code)

All dashboards and datasources are file-provisioned and survive `docker compose down -v`.

| Dashboard | UID | Datasource | Panels |
|---|---|---|---|
| Log Overview | `iiot-log-overview` | Loki | Log Volume, Error Rate, Level Distribution, Log Stream |
| Container Health | `iiot-container-health` | Prometheus | Top-5 Summary, App Services, Dapr Sidecars, Infrastructure, Observability |

Dashboard files live in `observability/grafana/provisioning/dashboards/json/`.

### Grafana Alerting (Provisioned as Code)

Two alert rules provisioned via `observability/grafana/provisioning/alerting/rules.yaml`:

| Rule | UID | Datasource | Query | Threshold |
|---|---|---|---|---|
| High Error Rate | `iiot-alrt-01-error-rate` | Loki | `rate({service=~".+"} \| level="error" [5m])` per service | > 0.05 errors/sec for 5m |
| Container Restart | `iiot-alrt-02-restart` | Prometheus | `changes(container_start_time_seconds{name=~"iiot-.*"}[5m])` | > 0 (immediate) |

Alert data pipeline follows the A (query) -> B (reduce) -> C (threshold) pattern with `condition: C`.

### Observability Configuration

```
observability/
  alloy/config.alloy           # Docker socket -> Loki pipeline (service/level label extraction)
  loki/loki-config.yaml        # Single-node config, filesystem storage, 30-day retention
  prometheus/prometheus.yaml    # cAdvisor + Node Exporter scrape targets (15s interval)
  grafana/provisioning/
    datasources/datasources.yaml   # Loki (uid: loki, default) + Prometheus (uid: prometheus)
    dashboards/
      provider.yaml                # Auto-discover JSON dashboards in json/ subdirectory
      json/log-overview.json       # Log analysis dashboard (4 panels, 3 variables)
      json/container-health.json   # Container health dashboard (28 panels, 5 row groups)
    alerting/rules.yaml            # Error rate + container restart alert rules
```

---

## Design Patterns

**Dapr CloudEvents unwrapping** — Dapr wraps pub/sub payloads in a CloudEvents envelope with the original data in a `data` field. All subscribers use `req.body.data || req.body` to handle both wrapped and unwrapped formats, and `express.json({ type: "*/*" })` to accept the `application/cloudevents+json` content type.

**MongoDB Change Streams** — The rule engine watches the `rules` collection via a Change Stream, so rule updates from the API/dashboard take effect immediately without restarting the service.

**Sidecar network sharing** — Each Dapr sidecar uses `network_mode: "service:<app>"` to share the app's network namespace, allowing app ↔ sidecar communication on `localhost`.

**OPC UA Information Model** — The OPC UA server exposes a hierarchical address space (Factory > Cluster > Machine > Sensor Variables) in namespace 1 (ns=1). Variables use string-based NodeIds (`ns=1;s=machine-001.temperature`) and return live simulated values via getter callbacks.

**OPC UA Gateway Pattern** — The gateway browses the server's address space at startup to discover all sensor NodeIds, then creates a subscription with MonitoredItems. On each DataValue change, it maps OPC UA concepts (StatusCode → `qualityCode`, sourceTimestamp, serverTimestamp) to the pipeline format and publishes to Kafka via Dapr. This demonstrates the standard OT→IT gateway pattern.

**SCADA Tag Registry** — The API exposes a tag registry (`GET /api/tags`) mapping OPC UA NodeIds to SCADA-style tag names (e.g., `M001_TEMP`) with engineering units and four-level alarm limits (HiHi/Hi/Lo/LoLo) per ISA-18.2 conventions.

**MQTT Command/Control** — Machine start/stop commands flow from the dashboard through the API to an MQTT broker (Mosquitto). The OPC UA server subscribes to `factory/commands/+` and starts/stops per-machine simulation intervals. Status acknowledgments are published to `factory/status/{machineId}`. This separates the data path (OPC UA → Kafka) from the control path (MQTT).

**Per-machine Simulation** — Each machine runs its own `setInterval` (stored in a `Map`), allowing individual machines to be started/stopped independently via MQTT commands without affecting other machines.
