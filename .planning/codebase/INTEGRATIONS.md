# External Integrations

**Analysis Date:** 2026-03-04

## APIs & External Services

**OPC UA (Industrial Protocol):**
- OPC UA Server - Industrial sensor data source
  - Service: `opcua-server` (`opcua-server/src/index.js`)
  - Endpoint: `opc.tcp://opcua-server:4840/UA/IIoTServer`
  - Port: 4840
  - Address Space: Hierarchical factory structure (Factory → Cluster → Machine → Sensors)
  - String NodeIds: `ns=1;s=machine-001.temperature`
  - Simulation: 30 machines × 3 sensors (temperature, pressure, vibration)
  - Client: `opcua-gateway` (`opcua-gateway/src/index.js`)
  - SDK/Client: `node-opcua` (2.133.0) and `node-opcua-client` (2.133.0)
  - Uses MonitoredItems subscription for real-time updates (publishing interval: 1000ms, sampling: 1000ms)

**MQTT (Machine Commands):**
- Mosquitto MQTT Broker (Eclipse Mosquitto 2)
  - Service: `mosquitto` in docker-compose
  - Port: 1883
  - Purpose: Machine control commands (start/stop)
  - Client: `mqtt` (5.10.4) package
  - OPC UA Server subscribes for commands (`opcua-server/src/mqttCommandHandler.js`)
  - API publishes commands (`api/src/mqttClient.js`)
  - Config: `mosquitto/mosquitto.conf`

**Dapr Pub/Sub Abstraction:**
- Runtime: Dapr sidecar 1.16.9
- Services with sidecars:
  - `consumer-dapr`: Consumes sensor-data topic
  - `opcua-gateway-dapr`: Publishes sensor-data topic
  - `rule-engine-dapr`: Subscribes to sensor-data, publishes to alerts
  - `api-dapr`: Receives both sensor-data and alerts topics
- HTTP Port: 3500 (default)
- Component definition: `dapr/components/pubsub-kafka.yaml`
- Pub/Sub routes:
  - `/dapr/subscribe` - Declares topic subscriptions per service
  - `/sensor-data` - Sensor readings from OPC UA gateway
  - `/alerts-sub` - Alert notifications from rule engine

## Data Storage

**Databases:**

**InfluxDB (Time-Series):**
- Version: 2 (influxdb:2)
- Container: `iiot-influxdb`
- Port: 8086
- Organization: `iiot-poc`
- Bucket: `sensors`
- Client: `@influxdata/influxdb-client` (1.35.0)
- Connection: Configured via env vars (INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG, INFLUX_BUCKET)
- Used by: `consumer/index.js` (writes sensor readings)
- Data Model: Points with tags (factory, sensor_type, sensor_id, node_id, quality_code, source) and fields (value, is_anomaly)
- Admin credentials: Initialized via docker-compose (username: admin, token: my-super-secret-token)

**MongoDB (Document Store):**
- Version: 7 with replica set enabled
- Container: `iiot-mongodb`
- Port: 27017
- Replica Set: rs0 (single-node for POC)
- Client: `mongodb` (7.1.0) driver
- Connection: Configured via env vars (MONGO_URL, MONGO_DB)
- Databases:
  - `iiot-alerts` - Alert documents with fields: nodeId, qualityCode, source, severity, shelved, acknowledged
- Used by:
  - `api/src/routes/alerts.js` - Alert queries, acknowledgment, shelving
  - `rule-engine/src/index.js` - Rule storage and alert writes
  - `rule-engine/src/ruleLoader.js` - Rule loading
- Initialization: `rule-engine-seed` runs once to populate rules collection

**Kafka (Event Stream):**
- Version: 3.7.0 (apache/kafka:3.7.0)
- Mode: KRaft (no Zookeeper dependency)
- Container: `iiot-kafka`
- Port: 9092 (PLAINTEXT), 9093 (CONTROLLER)
- Topics:
  - `sensor-data` - Sensor readings from OPC UA gateway
  - `alerts` - Alert events from rule engine
- Created by: `kafka-init` initialization container
- Accessed via: Dapr pub/sub abstraction (not directly by services)

**File Storage:**
- Local filesystem only (no external blob storage)
- Persistent volumes in docker-compose:
  - `kafka-data:/var/lib/kafka/data`
  - `influxdb-data:/var/lib/influxdb2`
  - `mongodb-data:/data/db`
  - `mosquitto-data:/mosquitto/data`

**Caching:**
- None configured (in-memory stats tracking only)

## Authentication & Identity

**Auth Provider:**
- None configured (all services run in private Docker network with no external auth)

**Implementation:**
- Services communicate via Docker service names (e.g., `mongodb:27017`, `influxdb:8086`)
- Network: Default bridge network in docker-compose (all services isolated to internal network)
- InfluxDB: Basic token auth via `INFLUX_TOKEN` (my-super-secret-token for POC)
- MongoDB: No auth configured (replSet only)
- Dapr: No auth for pub/sub (broker: none in pubsub-kafka.yaml)

## Monitoring & Observability

**Error Tracking:**
- None configured - Logging only via console.log

**Logs:**
- Approach: stdout/stderr via `console.log()` and `console.error()`
- Dapr logs visible via `docker logs iiot-consumer-dapr` etc.
- Services log statistics on intervals:
  - Consumer: Every 10 messages
  - OPC UA Gateway: Every 50 publishes
  - Rule Engine: Every 30 evaluations
  - OPC UA Server: Startup and shutdown events

**Health Checks:**
- OPC UA Gateway: GET `/health` (port 3004) returns published/error stats
- Consumer: GET `/health` (port 3001) returns processed/influxWrites stats
- Rule Engine: GET `/health` (port 3003) returns rulesLoaded/stats
- API: GET `/api/health` (port 3002) returns uptime

**Docker healthchecks:**
- Kafka: `kafka-broker-api-versions.sh` check every 5s
- MongoDB: `mongosh --eval "db.adminCommand('ping')"` every 5s
- InfluxDB: Service started check only (no explicit healthcheck)

## CI/CD & Deployment

**Hosting:**
- Docker Compose (local/dev)
- Kubernetes-ready via Dapr sidecar pattern (services use Dapr HTTP APIs)

**CI Pipeline:**
- None configured - CLAUDE.md notes "No tests or linting are configured yet"
- `docker compose up` is the single deployment command

**Build Process:**
- Multi-stage for dashboard:
  - Stage 1: Build with Node/pnpm/Vite
  - Stage 2: Serve with Nginx from `/usr/share/nginx/html`
- Single-stage for services:
  - Node 22 Alpine + pnpm install (frozen-lockfile) + CMD node src/index.js
- Dockerfiles: One per service (opcua-server, opcua-gateway, consumer, rule-engine, api, dashboard)

## Environment Configuration

**Required Env Vars:**

**OPC UA:**
- `OPCUA_PORT` - Server port (4840)
- `OPCUA_HOSTNAME` - Server hostname (opcua-server)
- `OPCUA_ENDPOINT` - Gateway connection URL
- `SIMULATION_INTERVAL_MS` - Sensor update interval (2000)

**API Services:**
- `APP_PORT` - Service port (varies by service)
- `DAPR_HTTP_PORT` - Dapr sidecar port (3500)

**InfluxDB:**
- `INFLUX_URL` - Server URL (http://influxdb:8086)
- `INFLUX_TOKEN` - Auth token (my-super-secret-token)
- `INFLUX_ORG` - Organization (iiot-poc)
- `INFLUX_BUCKET` - Bucket name (sensors)

**MongoDB:**
- `MONGO_URL` - Connection string (mongodb://mongodb:27017)
- `MONGO_DB` - Database name (iiot-alerts)

**MQTT:**
- `MQTT_BROKER_URL` - Mosquitto address (mqtt://mosquitto:1883)

**Secrets Location:**
- Defined inline in docker-compose.yaml:
  - InfluxDB admin token: `DOCKER_INFLUXDB_INIT_ADMIN_TOKEN: my-super-secret-token`
  - InfluxDB password: `DOCKER_INFLUXDB_INIT_PASSWORD: adminpassword`
- No `.env` file present in repository
- Secrets file `.env` (listed in Dockerfile comments) would be required for production deployment

## Webhooks & Callbacks

**Incoming:**
- Dapr pub/sub message handlers (HTTP POST):
  - `/sensor-data` - Consumer and API subscriptions
  - `/alerts-sub` - API subscription for rule engine alerts
- Health endpoints (HTTP GET):
  - `/health` - OPC UA Gateway, Consumer, Rule Engine
  - `/api/health` - API
- OPC UA subscription callbacks via MonitoredItems:
  - `monitoredItem.on("changed", callback)` in opcua-gateway/src/index.js

**Outgoing:**
- OPC UA subscription publishes (Dapr relay):
  - `http://localhost:3500/v1.0/publish/sensor-pubsub/sensor-data` (opcua-gateway)
- Alert publishes (Dapr relay):
  - `http://localhost:3500/v1.0/publish/sensor-pubsub/alerts` (rule-engine)
- MQTT publish for machine commands:
  - `getMqttClient().publish(topic, message)` in api/src/mqttClient.js
- MongoDB writes:
  - Alert documents from rule-engine/src/index.js
  - Rule queries from api/src/routes/rules.js

## Data Flow

**Sensor Ingestion:**
1. OPC UA Server (`opcua-server/src/index.js`) simulates 30 machines × 3 sensors
2. OPC UA Gateway (`opcua-gateway/src/index.js`) subscribes via MonitoredItems
3. Gateway publishes to Dapr: `POST /v1.0/publish/sensor-pubsub/sensor-data`
4. Dapr routes to Kafka topic `sensor-data`

**Consumer & Storage:**
1. Consumer (`consumer/index.js`) subscribes via Dapr `/dapr/subscribe`
2. Receives POST to `/sensor-data` with message payload
3. Writes Point to InfluxDB with tags (factory, sensor_type, node_id, quality_code, source)
4. Broadcasts to WebSocket clients via API

**Rule Evaluation:**
1. Rule Engine (`rule-engine/src/index.js`) subscribes to `sensor-data` topic
2. Loads rules from MongoDB (`rule-engine/src/ruleLoader.js`)
3. Evaluates thresholds (ruleEngine/src/evaluator.js)
4. Triggers alerts → MongoDB write + Dapr publish to `alerts` topic
5. API receives via `/alerts-sub` handler, broadcasts to WebSocket

**API & WebSocket:**
1. API (`api/src/index.js`) handles REST endpoints:
   - `/api/sensors` - Sensor data from InfluxDB
   - `/api/alerts` - Alert management (get, ack, shelve)
   - `/api/rules` - Rule CRUD
   - `/api/tags` - SCADA tag registry
   - `/api/machines` - Machine metadata
2. WebSocket server (`api/src/ws/handler.js`) broadcasts events:
   - `sensor:data` - From consumer subscription
   - `sensor:alert` - From rule engine subscription

---

*Integration audit: 2026-03-04*
