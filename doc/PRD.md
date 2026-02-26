# PRD — IIoT POC: Industrial Sensor Monitoring

## 1. Vision

Build a **proof of concept** IIoT (Industrial Internet of Things) platform capable of:

- Collecting real-time sensor data via **MQTT**
- Routing data streams through a **Kafka** event bus for decoupling and scalability
- Abstracting inter-service messaging via **Dapr** sidecars (pub/sub, input bindings) — no direct Kafka/MQTT client imports in services
- Storing time-series data in **InfluxDB**, alerts and threshold rules in **MongoDB**
- Evaluating configurable threshold rules through a dedicated **Rule Engine** service
- Exposing data through a **REST API + WebSocket**
- Visualizing everything in a **real-time React dashboard** with rules management

The POC simulates an industrial environment with temperature, pressure and vibration sensors.

## 2. Architecture Overview

```mermaid
graph LR
    SIM["Sensor Simulator<br/>(Node.js + MQTT)"]
    MQTT["Mosquitto<br/>(MQTT Broker)"]
    DAPR_BIND["Dapr MQTT<br/>Input Binding"]
    KAFKA["Kafka<br/>(Event Bus)"]
    BRIDGE["Dapr Bridge<br/>(Node.js + Dapr sidecar)"]
    CONSUMER["Consumer<br/>(Node.js + Dapr sidecar)"]
    RULES["Rule Engine<br/>(Node.js + Dapr sidecar)"]
    INFLUX["InfluxDB<br/>(Time Series)"]
    MONGO["MongoDB<br/>(Alerts + Rules)"]
    API["Express API<br/>(REST + WS + Dapr sidecar)"]
    DASH["React Dashboard<br/>(Real-time UI)"]

    SIM -->|publish| MQTT
    MQTT --> DAPR_BIND
    DAPR_BIND -->|"POST /mqtt-sensor-binding"| BRIDGE
    BRIDGE -->|"Dapr pub/sub<br/>sensor-data topic"| KAFKA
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
    participant S as Simulator
    participant M as Mosquitto
    participant DB as Dapr MQTT Binding
    participant B as Bridge (Dapr)
    participant K as Kafka
    participant C as Consumer (Dapr)
    participant R as Rule Engine (Dapr)
    participant I as InfluxDB
    participant MDB as MongoDB
    participant A as API (Dapr)
    participant D as Dashboard

    S->>M: publish sensor reading
    M->>DB: MQTT message on sensors/#
    DB->>B: POST /mqtt-sensor-binding
    B->>K: Dapr pub/sub → sensor-data topic
    K->>C: Dapr subscription
    C->>I: write time-series point
    K->>R: Dapr subscription
    R->>MDB: load rules + write alert (if triggered)
    R->>K: Dapr pub/sub → alerts topic
    K->>A: Dapr subscription (sensor-data + alerts)
    A->>D: push via WebSocket
    D->>A: GET /api/sensors (REST)
    D->>A: GET/PUT/POST/DELETE /api/rules
    D->>A: PATCH /api/alerts/:id/ack
```

             |

## 4. Tech Stack

| Component         | Technology         | Rationale                                                      |
|-------------------|--------------------|----------------------------------------------------------------|
| MQTT Broker       | Mosquitto 2.x      | Lightweight, industrial standard, simple configuration         |
| Event Bus         | Kafka (KRaft)      | Producer/consumer decoupling, scalability, replay              |
| Dapr Runtime      | Dapr 1.16+          | Sidecar abstraction for pub/sub and bindings, no vendor lock-in |
| Dapr Components   | YAML config         | Declarative pub/sub (Kafka) and input binding (MQTT) config    |
| Time Series DB    | InfluxDB 2.x       | Optimized for time-series, Flux query language, retention      |
| Alert / Rule Store| MongoDB 7.x        | Flexible document model for alerts and rules, rich queries     |
| Backend Services  | Node.js 20 LTS     | Mature ecosystem, native async I/O                             |
| API               | Express 5.x        | Standard, easy WebSocket middleware integration                |
| Frontend          | React 18 + Vite    | Reactive components, rich charting ecosystem                   |
| Charts            | Recharts            | Simple, declarative, native React integration                  |
| Containerization  | Docker Compose      | Local orchestration, reproducibility                           |



