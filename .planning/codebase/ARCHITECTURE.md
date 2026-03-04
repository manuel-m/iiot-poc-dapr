# Architecture

**Analysis Date:** 2026-03-04

## Pattern Overview

**Overall:** Event-driven microservices with Dapr pub/sub abstraction and sidecar pattern. Data flows from OPC UA industrial protocol sources through a distributed pipeline into time-series and alert storage, with real-time dashboard visualization.

**Key Characteristics:**
- Dapr sidecar pattern abstracts Kafka messaging from application code
- Producer/subscriber topology: gateway publishes sensor data, consumer/rule-engine subscribe
- Service-oriented with single responsibility: acquisition → ingestion → processing → presentation
- Loose coupling via pub/sub; tight data model (JSON sensor readings + alert documents)
- Graceful shutdown handling via SIGINT/SIGTERM in all services

## Layers

**OPC UA Acquisition Layer:**
- Purpose: Exposes industrial sensor data from simulated machines via OPC UA protocol
- Location: `opcua-server/src/`, `opcua-gateway/src/`
- Contains: OPC UA server with simulated address space, sensor discovery, subscription management
- Depends on: node-opcua, mqtt (for machine commands), node:net
- Used by: OPC UA Gateway (client), external OPC UA tools (opcua-commander)

**Data Ingestion Layer:**
- Purpose: Bridges OPC UA events to pub/sub; receives and writes time-series data
- Location: `opcua-gateway/src/index.js`, `consumer/index.js`
- Contains: OPC UA client with MonitoredItems subscriptions, Dapr pub/sub publisher, InfluxDB write client
- Depends on: OPC UA client, Dapr HTTP API, InfluxDB client
- Used by: Dapr sidecars, Kafka, InfluxDB

**Processing Layer:**
- Purpose: Evaluates rules on incoming sensor data; generates alerts
- Location: `rule-engine/src/`
- Contains: Rule loader from MongoDB, threshold evaluator, alert publisher
- Depends on: MongoDB (rules + alerts), Dapr pub/sub, rule evaluation logic
- Used by: Alert storage (MongoDB), API layer (WebSocket broadcast)

**API & Presentation Layer:**
- Purpose: Exposes queryable metrics, alerts, tags, and real-time WebSocket feed
- Location: `api/src/`, `dashboard/src/`
- Contains: Express REST endpoints (sensors, alerts, rules, tags), WebSocket server, React SPA
- Depends on: InfluxDB (query), MongoDB (alerts), Dapr pub/sub (broadcast hook)
- Used by: Dashboard, external monitoring tools

**Infrastructure Layer:**
- Purpose: Message broker, databases, component configuration
- Location: `dapr/components/`, `docker-compose.yaml`
- Contains: Kafka (via KRaft), InfluxDB, MongoDB replica set, Dapr sidecars
- Depends on: Container orchestration (Docker)
- Used by: All microservices via Dapr or direct client connections

## Data Flow

**Inbound (Acquisition → Storage):**

1. OPC UA Server (`opcua-server/src/index.js`)
   - Starts: Creates OPC UA server on port 4840
   - Builds address space: Factory > Clusters > Machines > Sensors (from `machines.json`)
   - Simulates: Updates sensor values in addressSpace with 2000ms interval
   - Exposes: Hierarchical OPC UA information model with string NodeIds like `ns=1;s=machine-001.temperature`

2. OPC UA Gateway (`opcua-gateway/src/index.js`)
   - Discovers: Browses OPC UA address space using `discoverSensorNodes()` in `opcua-gateway/src/discovery.js`
   - Subscribes: Creates MonitoredItems for each discovered sensor variable
   - Transforms: Maps OPC UA DataValue (with quality codes, timestamps) to sensor data JSON
   - Publishes: Calls `publishToDapr()` to POST to `http://localhost:3500/v1.0/publish/sensor-pubsub/sensor-data` (Dapr HTTP)

3. Dapr Kafka Bridge (via `dapr/components/pubsub-kafka.yaml`)
   - Brokers: Kafka at `kafka:9092` in KRaft mode
   - Topics: `sensor-data` (gateway → subscribers), `alerts` (rule-engine → subscribers)

4. Consumer (`consumer/index.js`)
   - Subscribes: Dapr declares subscription via `/dapr/subscribe` endpoint
   - Receives: POST to `/sensor-data` route with Dapr envelope containing sensor data
   - Writes: Creates InfluxDB Point with tags (sensor_id, node_id, quality_code, source) and field (value)
   - Flushes: Batches writes, flushes every 10 processed messages

5. Rule Engine (`rule-engine/src/index.js`)
   - Subscribes: Dapr subscription for `sensor-data` topic
   - Evaluates: Calls `evaluate()` from `rule-engine/src/evaluator.js` matching sensor type to loaded rules
   - Triggers: For each matched rule condition (e.g., temperature > 85°C), creates alert document
   - Publishes: Writes alert to MongoDB and publishes to `alerts` topic via Dapr
   - Broadcasts: API WebSocket subscribers receive alert via `/alerts-sub` Dapr route

**Outbound (Storage → Presentation):**

1. REST API Queries (`api/src/routes/`)
   - `/api/sensors/latest`: InfluxDB Flux query for last 5min reading per sensor type
   - `/api/sensors/history?type=temperature&range=1h`: Aggregated 10s mean over time range
   - `/api/alerts`: MongoDB find() filtered by severity, acknowledged, limit
   - `/api/alerts/:id/ack`: MongoDB updateOne() to set acknowledged=true
   - `/api/tags`: Builds live registry from `machines.json` with SCADA alarm limits (HiHi/Hi/Lo/LoLo)

2. WebSocket Real-Time (`api/src/ws/handler.js`)
   - Connection: Opens bidirectional channel per client in `/ws` endpoint
   - Broadcast: When Dapr routes `/sensor-data` or `/alerts-sub` POST to API, calls `broadcast(event, data)` to all connected clients
   - Events: `sensor:data` (live readings), `sensor:alert` (triggered alerts)
   - Heartbeat: Clients send `{"type":"ping"}`, API responds `{"event":"pong"}`

3. Dashboard (`dashboard/src/App.jsx`)
   - WebSocket Hook: `useWebSocket()` connects to `/ws` and listens for `sensor:data` and `sensor:alert` events
   - Sensor Hook: `useSensorData()` accumulates real-time values and history, tracks acknowledged alerts
   - Tabs: Monitor (gauges + rules), Process View (SVG synoptic), Alarms (ISA-18.2 manager)
   - Components: MachineMonitor, SensorChart, AlarmManager, ProcessView, TagBrowser

**State Management:**

- Machine metadata: Persisted in `machines.json` (deployed to all containers)
- Rules: Stored in MongoDB collection `alerts.rules`, loaded at startup
- Sensor values (recent): In InfluxDB (time-series measurement `sensor_reading` with 30-day retention default)
- Alert records: In MongoDB collection `alerts.alerts` with acknowledged/shelved state
- Real-time state: Ephemeral in dashboard React hooks; reconstructed from WebSocket events

## Key Abstractions

**Sensor Data:**
- Purpose: Canonical representation of a measured value from an industrial sensor
- Examples: `opcua-gateway/src/index.js` lines 123-142 (sensorData object)
- Pattern: Include source metadata (nodeId, qualityCode, source="opcua"), measurement (value, unit, timestamp), and identity (sensorId, machineId, clusterId)
- Format: JSON with string timestamps in ISO 8601

**Alert Document:**
- Purpose: Represents a triggered rule with full context for investigation
- Examples: `rule-engine/src/evaluator.js` lines 27-43 (triggered alert object)
- Pattern: Captures rule condition (ruleId, severity, message), measurement (value, threshold, unit), and OPC UA metadata (nodeId, qualityCode)
- Storage: MongoDB with lifecycle state (acknowledged, shelved, shelvedUntil)

**OPC UA Address Space:**
- Purpose: Hierarchical information model exposing factory structure and sensor variables
- Examples: `opcua-server/src/addressSpace.js` (address space build), `machines.json` (machine config)
- Pattern: Factory > Clusters > Machines > Sensors (3 types: temperature, pressure, vibration)
- NodeIds: String format `ns=1;s=machine-001.temperature` matching path

**Dapr Pub/Sub Envelope:**
- Purpose: Decouples publishers from subscribers; provides topic-based routing
- Examples: `consumer/index.js` lines 51-59 (subscription declaration), lines 62-82 (message handler)
- Pattern: Publisher POSTs to `/v1.0/publish/{pubsubName}/{topic}` with JSON body; Dapr delivers via subscriber `/dapr/subscribe` declaration
- Topics: `sensor-data` (gateway → consumer + rule-engine), `alerts` (rule-engine → api)

**SCADA Tag Registry:**
- Purpose: Machine-readable catalog of all monitored points with engineering units and alarm setpoints
- Examples: `api/src/routes/tags.js` lines 22-52 (buildTagRegistry function)
- Pattern: Derives from `machines.json` at request time; includes HiHi/Hi/Lo/LoLo limits per sensor type
- Endpoint: `GET /api/tags` (full registry), `GET /api/tags/:nodeId` (single tag)

## Entry Points

**OPC UA Server (`opcua-server/src/index.js`):**
- Location: `opcua-server/src/index.js` (main function, lines 12-61)
- Triggers: Container startup via `docker compose up`
- Responsibilities:
  - Initialize OPC UA server on configurable port (default 4840)
  - Build address space from `machines.json` machine configuration
  - Start sensor value simulation loop (every SIMULATION_INTERVAL_MS)
  - Connect to MQTT broker for machine start/stop commands
  - Expose endpoints: OPC UA server URL, MQTT subscriptions

**OPC UA Gateway (`opcua-gateway/src/index.js`):**
- Location: `opcua-gateway/src/index.js` (startGateway function, lines 59-162)
- Triggers: Container startup; retries connection to OPC UA server up to 30 times
- Responsibilities:
  - Connect to OPC UA server and create session
  - Discover sensor nodes via address space browse (discovery.js)
  - Create monitored item subscriptions for each sensor
  - On value change: transform DataValue to sensor JSON, publish via Dapr
  - Expose health endpoint: `GET /health` (stats)

**Consumer (`consumer/index.js`):**
- Location: `consumer/index.js` (app listeners, lines 89-93)
- Triggers: Container startup; waits for Dapr subscription registration
- Responsibilities:
  - Declare subscription via `/dapr/subscribe` endpoint
  - Receive sensor data POSTs from Dapr on `/sensor-data` route
  - Write InfluxDB points with OPC UA tags (node_id, quality_code, source)
  - Flush writes in batches for efficiency

**API (`api/src/index.js`):**
- Location: `api/src/index.js` (start function, lines 14-81)
- Triggers: Container startup; initializes MongoDB, Dapr subscriptions
- Responsibilities:
  - Start Express app on PORT (default 3002)
  - Register REST routes: sensors, alerts, rules, tags, machines
  - Initialize MongoDB connection (alerts collection)
  - Set up WebSocket server on `/ws` path
  - Declare Dapr subscriptions for sensor-data and alerts topics
  - Broadcast pub/sub events to connected WebSocket clients

**Rule Engine (`rule-engine/src/index.js`):**
- Location: `rule-engine/src/index.js` (start function, lines 91-101)
- Triggers: Container startup after MongoDB ready
- Responsibilities:
  - Load rules from MongoDB at startup
  - Declare Dapr subscription for sensor-data topic
  - Receive readings POSTs from Dapr on `/sensor-data` route
  - Find matching rules per sensor type, evaluate conditions
  - Write triggered alerts to MongoDB and publish via Dapr

**Dashboard (`dashboard/src/App.jsx`):**
- Location: `dashboard/src/App.jsx` (App component, lines 20-113)
- Triggers: Browser navigation to http://localhost:5173 (Vite dev server or nginx proxy)
- Responsibilities:
  - Connect via `useWebSocket()` hook to API `/ws` endpoint
  - Fetch machines, rules, tags, current sensors via REST and WebSocket
  - Render tabs: Monitor (sensors + rules), Process View (SVG), Alarms (ISA-18.2)
  - Allow user interaction: acknowledge/shelve alerts, update rules, start/stop machines

## Error Handling

**Strategy:** Fail fast with logging; graceful shutdown on process signals; retry connection loops for network dependencies.

**Patterns:**

- **Connection Retries:** OPC UA Gateway retries connection 30 times with 3s backoff (lines 70-84 in `opcua-gateway/src/index.js`)
- **Catch & Log:** All async handlers wrap try-catch with `console.error()` for debugging
- **Graceful Shutdown:** All services listen to `process.on("SIGINT")` and `process.on("SIGTERM")` to close connections (example: `opcua-server/src/index.js` lines 50-60)
- **Dapr Errors:** Consumer and Rule Engine return HTTP 500 on processing error; Dapr retries with backoff
- **InfluxDB/MongoDB:** Failures log to console; individual writes may fail without crashing service
- **WebSocket:** Client disconnect logged; broadcast tolerates closed connections (checks `readyState === 1` before send)

## Cross-Cutting Concerns

**Logging:**
- Tool: `console.log()` (stdout to Docker logs)
- Approach: Startup messages, stats counters (every 10-50 messages), errors
- Examples: `opcua-gateway/src/index.js` line 43 prints stats every 50 published messages

**Validation:**
- Approach: Whitelist validation on untrusted user inputs (prevent Flux/MongoDB injection)
- Examples:
  - `api/src/routes/sensors.js` lines 59-63: Validate sensor type and range parameters against known lists
  - `api/src/routes/alerts.js` lines 42-52: Validate ObjectId for MongoDB before query

**Authentication:**
- Approach: None currently; assumed private network (docker-compose internal)
- Consideration: OPC UA server uses SecurityPolicy.None, MessageSecurityMode.None

**Rate Limiting:**
- Approach: None implemented
- Consideration: Dapr subscriber queues messages; InfluxDB write client batches

---

*Architecture analysis: 2026-03-04*
