# PRD — IIoT POC: Industrial Sensor Monitoring

## 1. Vision

Build a **proof of concept** IIoT (Industrial Internet of Things) platform capable of:

- Collecting real-time sensor data via **OPC UA** — the industrial automation standard
- Exposing an **OPC UA information model** (address space with namespaces, NodeIds, and typed variables) via a dedicated OPC UA server
- Bridging OPC UA to IT messaging via an **OPC UA Gateway** using subscriptions and monitored items
- Routing data streams through a **Kafka** event bus for decoupling and scalability
- Abstracting inter-service messaging via **Dapr** sidecars (pub/sub) — no direct Kafka client imports in services
- Storing time-series data in **InfluxDB** (with OPC UA tags: `node_id`, `quality_code`, `source`), alerts and threshold rules in **MongoDB**
- Evaluating configurable threshold rules through a dedicated **Rule Engine** service
- Providing a **SCADA Tag Registry** mapping NodeIds to tag names with alarm limits (HiHi/Hi/Lo/LoLo)
- Exposing data through a **REST API + WebSocket**
- Visualizing everything in a **real-time React dashboard** with SCADA-inspired views: Monitor (tag browser + per-machine charts), Process View (synoptic), and Alarm Manager (with shelving)
- Controlling individual machines via **MQTT commands** (start/stop) through a Mosquitto broker, separating the data path (OPC UA) from the control path (MQTT)

- **Supervising** the entire pipeline with centralized structured logging (**pino**), log aggregation (**Loki** + **Grafana Alloy**), container and host metrics (**Prometheus** + **cAdvisor** + **Node Exporter**), pre-built **Grafana** dashboards, and provisioned alert rules — all as code, zero manual setup

The POC simulates an industrial environment with temperature, pressure and vibration sensors exposed through an OPC UA server.

## 2. Architecture Overview

```mermaid
graph LR
    OPCUA_SRV["OPC UA Server<br/>(node-opcua :4840)"]
    MQTT["Mosquitto<br/>(MQTT :1883)"]
    OPCUA_GW["OPC UA Gateway<br/>(MonitoredItems)"]
    KAFKA["Kafka<br/>(Event Bus)"]
    CONSUMER["Consumer<br/>(Node.js + Dapr sidecar)"]
    RULES["Rule Engine<br/>(Node.js + Dapr sidecar)"]
    INFLUX["InfluxDB<br/>(Time Series)"]
    MONGO["MongoDB<br/>(Alerts + Rules)"]
    API["Express API<br/>(REST + WS + Dapr sidecar)"]
    DASH["React Dashboard<br/>(SCADA views)"]

    API -->|"MQTT publish"| MQTT
    MQTT -->|"start/stop commands"| OPCUA_SRV
    OPCUA_SRV -->|"subscriptions"| OPCUA_GW
    OPCUA_GW -->|"Dapr pub/sub<br/>sensor-data topic"| KAFKA
    KAFKA -->|"Dapr pub/sub"| CONSUMER
    KAFKA -->|"Dapr pub/sub"| RULES
    KAFKA -->|"Dapr pub/sub<br/>sensor-data + alerts"| API
    CONSUMER -->|write metrics| INFLUX
    RULES -->|load rules<br/>write alerts| MONGO
    RULES -->|"Dapr pub/sub<br/>alerts topic"| KAFKA
    INFLUX --> API
    MONGO --> API
    API -->|REST + WS| DASH
```

### Data Flow

```mermaid
sequenceDiagram
    participant OPCUA as OPC UA Server
    participant GW as OPC UA Gateway
    participant K as Kafka
    participant C as Consumer (Dapr)
    participant R as Rule Engine (Dapr)
    participant I as InfluxDB
    participant MDB as MongoDB
    participant A as API (Dapr)
    participant D as Dashboard

    OPCUA-->>GW: MonitoredItem DataValue change
    GW->>K: Dapr pub/sub → sensor-data topic
    K->>C: Dapr subscription
    C->>I: write time-series point (+ node_id, quality_code tags)
    K->>R: Dapr subscription
    R->>MDB: load rules + write alert (if triggered)
    R->>K: Dapr pub/sub → alerts topic
    K->>A: Dapr subscription (sensor-data + alerts)
    A->>D: push via WebSocket
    D->>A: GET /api/sensors (REST)
    D->>A: GET /api/tags (Tag Registry)
    D->>A: GET/PUT/POST/DELETE /api/rules
    D->>A: PATCH /api/alerts/:id/ack
    D->>A: PATCH /api/alerts/:id/shelve
    D->>A: POST /api/machines/:id/start|stop
    A->>MQTT: publish factory/commands/{machineId}
    MQTT->>OPCUA: start/stop machine simulation
```

## 4. Tech Stack

| Component         | Technology         | Rationale                                                      |
|-------------------|--------------------|----------------------------------------------------------------|
| OPC UA Server     | node-opcua          | OPC UA information model, address space, namespaces, NodeIds   |
| OPC UA Gateway    | node-opcua-client   | Client subscriptions, monitored items, OT→IT gateway pattern   |
| MQTT Broker       | Mosquitto 2.x       | Machine command/control (start/stop), lightweight pub/sub      |
| Event Bus         | Kafka (KRaft)      | Producer/consumer decoupling, scalability, replay              |
| Dapr Runtime      | Dapr 1.16+          | Sidecar abstraction for pub/sub, no vendor lock-in             |
| Dapr Components   | YAML config         | Declarative pub/sub (Kafka) config                             |
| Time Series DB    | InfluxDB 2.x       | Optimized for time-series, Flux query language, retention      |
| Alert / Rule Store| MongoDB 7.x        | Flexible document model for alerts and rules, rich queries     |
| Backend Services  | Node.js 22         | Mature ecosystem, native async I/O                             |
| API               | Express 5.x        | Standard, easy WebSocket middleware integration                |
| Frontend          | React 19 + Vite    | Reactive components, rich charting ecosystem                   |
| Charts            | Recharts            | Simple, declarative, native React integration                  |
| Structured Logging| pino                | JSON (NDJSON) logs with level/service labels for Loki          |
| Log Aggregation   | Loki + Grafana Alloy| Centralized log search, Docker socket collection               |
| Metrics           | Prometheus + cAdvisor + Node Exporter | Container CPU/memory/restarts, host metrics    |
| Dashboards/Alerts | Grafana 12           | Pre-built log and container health dashboards, alert rules     |
| Containerization  | Docker Compose      | Local orchestration, reproducibility                           |
