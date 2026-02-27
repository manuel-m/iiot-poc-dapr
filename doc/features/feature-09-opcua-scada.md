# Feature 09 — OPC UA Server, Gateway & SCADA Dashboard

## Objective

Replace the MQTT data path with OPC UA as the sole sensor data source, teaching key industrial automation concepts:

1. **OPC UA Server** — exposes a structured address space (Factory > Cluster > Machine > Sensor) with live simulated values
2. **OPC UA Gateway** — subscribes to the server via MonitoredItems and forwards DataValues to Kafka through Dapr
3. **Enriched Data Model** — adds `nodeId`, `qualityCode`, `sourceTimestamp`, `serverTimestamp`, and `source` fields to all sensor readings
4. **Tag Registry** — SCADA-style tag-based addressing with alarm limits (HiHi/Hi/Lo/LoLo)
5. **SCADA Dashboard Views** — Process View (synoptic), Alarm Manager (with shelving), Tag Browser (address space tree)

OPC UA is the only data source into Kafka. MQTT (Mosquitto) is used separately for machine command/control (start/stop).

## Prerequisites

- **Features 01–08** completed (full pipeline with 30 machines operational)

---

## 1. OPC UA Server (`opcua-server/`)

### 1.1 Purpose

An OPC UA server built with `node-opcua` that creates an information model representing the factory floor. It simulates sensor values using the same ranges and 10% anomaly probability as the original simulator.

### 1.2 Address Space Structure

The key OPC UA concept: a hierarchical information model of typed nodes.

```
Root / Objects
 └─ IIoTFactory (Folder, ns=1)
     ├─ cluster-A (Folder)
     │   ├─ machine-001 (Object)
     │   │   ├─ temperature  (Variable, NodeId: ns=1;s=machine-001.temperature)
     │   │   ├─ pressure     (Variable, NodeId: ns=1;s=machine-001.pressure)
     │   │   └─ vibration    (Variable, NodeId: ns=1;s=machine-001.vibration)
     │   ├─ machine-002 ...
     │   └─ ...
     ├─ cluster-B (Folder)
     └─ cluster-C (Folder)
```

- **ns=0** is the OPC UA standard namespace; **ns=1** is the application namespace
- Variables use string-based NodeIds: `ns=1;s=machine-001.temperature`
- Each variable's `get()` callback returns the latest simulated value as a `Variant`
- `minimumSamplingInterval: 1000` is set on all variables

### 1.3 Server Configuration

```javascript
new OPCUAServer({
  port: 4840,
  resourcePath: "/UA/IIoTServer",
  hostname: "opcua-server",          // advertises correct Docker hostname
  alternateHostname: ["localhost"],   // for local development
});
```

The `hostname` setting is critical in Docker: without it the server advertises the container ID (e.g., `opc.tcp://f887d1ea986c:4840`) which won't resolve from other containers.

### 1.4 Per-machine Simulation

Each machine runs its own `setInterval` (stored in a `Map<machineId, intervalId>`), allowing individual machines to be started/stopped independently. The exported functions `startMachineSimulation(machineId, intervalMs)` and `stopMachineSimulation(machineId)` are called by the MQTT command handler. Same sensor ranges and 10% anomaly probability as the original simulator.

### 1.5 MQTT Command Handler

The OPC UA server connects to Mosquitto and subscribes to `factory/commands/+`. On receiving a `{command: "start"|"stop"}` payload, it calls the per-machine simulation functions and publishes an acknowledgment to `factory/status/{machineId}`.

### 1.6 File Structure

```
opcua-server/
├── package.json              # node-opcua, mqtt dependencies
├── Dockerfile
├── machines.json             # Copy of simulator/machines.json
└── src/
    ├── index.js              # Server initialization and startup
    ├── addressSpace.js       # Builds the OPC UA information model + per-machine simulation
    ├── mqttCommandHandler.js # MQTT listener for start/stop commands
    └── sensorSimulation.js   # Sensor value generator (reuses ranges)
```

### 1.7 Environment Variables

| Variable | Default | Description |
|---|---|---|
| `OPCUA_PORT` | `4840` | Server listen port |
| `OPCUA_HOSTNAME` | `opcua-server` | Advertised hostname in endpoint URL |
| `SIMULATION_INTERVAL_MS` | `2000` | Value update interval |
| `MACHINES_FILE` | `./machines.json` | Machine configuration path |
| `MQTT_BROKER_URL` | `mqtt://mosquitto:1883` | MQTT broker for command/control |

---

## 2. OPC UA Gateway (`opcua-gateway/`)

### 2.1 Purpose

Demonstrates the OPC UA client pattern — sessions, subscriptions, monitored items — and the real-world "gateway" pattern that bridges OPC UA (OT) to Kafka (IT).

### 2.2 Client Lifecycle

```mermaid
sequenceDiagram
    participant GW as Gateway
    participant SRV as OPC UA Server
    participant KFK as Kafka (via Dapr)

    GW->>SRV: OPCUAClient.connect(endpoint)
    GW->>SRV: createSession()
    GW->>SRV: browse(IIoTFactory) → discover all sensor NodeIds
    GW->>SRV: createSubscription2({ publishingInterval: 1000 })
    loop For each sensor NodeId
        GW->>SRV: subscription.monitor(nodeId, { samplingInterval: 1000 })
    end
    loop On MonitoredItem change
        SRV-->>GW: DataValue (value + statusCode + timestamps)
        GW->>KFK: publish enriched message via Dapr
    end
```

### 2.3 Address Space Discovery

Instead of hardcoding NodeIds, the gateway browses the address space at startup:

```
Objects → IIoTFactory → cluster-* → machine-* → (sensor variables)
```

This discovers all sensor variables dynamically, returning `{ nodeId, clusterId, machineId, sensorType }` for each.

### 2.4 Data Mapping

On each MonitoredItem change, the gateway maps the OPC UA `DataValue` to the pipeline format:

```json
{
  "sensorId": "machine-001-temperature-01",
  "machineId": "machine-001",
  "clusterId": "cluster-A",
  "factoryId": "cluster-A",
  "type": "temperature",
  "value": 72.45,
  "unit": "°C",
  "timestamp": "2026-02-27T...",
  "isAnomaly": false,
  "nodeId": "ns=1;s=machine-001.temperature",
  "qualityCode": "Good",
  "sourceTimestamp": "2026-02-27T...",
  "serverTimestamp": "2026-02-27T...",
  "source": "opcua"
}
```

### 2.5 Connection Retry

The gateway retries connection to the OPC UA server up to 30 times with 3-second intervals, handling container startup ordering.

### 2.6 File Structure

```
opcua-gateway/
├── package.json              # node-opcua-client, express
├── Dockerfile
└── src/
    ├── index.js              # Client lifecycle, monitored items, Dapr publishing
    └── discovery.js          # Address space browsing to find sensor NodeIds
```

### 2.7 Environment Variables

| Variable | Default | Description |
|---|---|---|
| `APP_PORT` | `3004` | Express health endpoint port |
| `OPCUA_ENDPOINT` | `opc.tcp://opcua-server:4840/UA/IIoTServer` | Server endpoint |
| `DAPR_HTTP_PORT` | `3500` | Dapr sidecar port |
| `PUBLISHING_INTERVAL_MS` | `1000` | OPC UA subscription publishing interval |
| `SAMPLING_INTERVAL_MS` | `1000` | MonitoredItem sampling interval |

---

## 3. Enriched Data Model

### 3.1 New Fields

All sensor readings now include OPC UA-specific fields:

| Field | Type | Value | Description |
|---|---|---|---|
| `nodeId` | string | `ns=1;s=machine-001.temperature` | OPC UA Node identifier |
| `qualityCode` | string | `"Good"` / `"Uncertain"` | OPC UA data quality (from StatusCode) |
| `sourceTimestamp` | ISO string | From `DataValue` | When value was generated |
| `serverTimestamp` | ISO string | From `DataValue` | When server processed it |
| `source` | string | `"opcua"` | Data source identifier |

### 3.2 Files Modified

| File | Change |
|---|---|
| `simulator/sensorGenerator.js` | Added `nodeId`, `qualityCode`, `sourceTimestamp`, `serverTimestamp`, `source: "opcua"` |
| `consumer/index.js` | Added `node_id`, `quality_code`, `source` as InfluxDB tags; uses `sourceTimestamp` as point timestamp |
| `rule-engine/src/evaluator.js` | Includes `nodeId`, `qualityCode`, `source` in alert documents |

### 3.3 Updated InfluxDB Schema

| Tag | Type | Description |
|---|---|---|
| `node_id` | string | OPC UA NodeId |
| `quality_code` | string | `Good`, `Uncertain`, `Bad` |
| `source` | string | `opcua` |

### 3.4 Updated Alert Schema

```json
{
  "ruleId": "rule-temp-high",
  "sensorId": "machine-001-temperature-01",
  "type": "temperature",
  "value": 95.5,
  "unit": "°C",
  "threshold": 85,
  "severity": "critical",
  "message": "Temperature exceeds 85 °C",
  "nodeId": "ns=1;s=machine-001.temperature",
  "qualityCode": "Good",
  "source": "opcua",
  "timestamp": "...",
  "createdAt": "...",
  "acknowledged": false
}
```

---

## 4. Tag Registry (SCADA Concept)

### 4.1 Purpose

In SCADA systems, every I/O point has a "tag name" — a human-readable alias for the hardware address. The tag registry maps OPC UA NodeIds to SCADA tag names and defines alarm limits.

### 4.2 API Endpoint

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/tags` | Full tag registry (all machines, all sensors) |
| `GET` | `/api/tags/:nodeId` | Single tag by NodeId |

### 4.3 Tag Schema

```json
{
  "tagName": "M001_TEMP",
  "nodeId": "ns=1;s=machine-001.temperature",
  "machineId": "machine-001",
  "clusterId": "cluster-A",
  "sensorType": "temperature",
  "description": "temperature sensor on machine-001",
  "engineeringUnit": "°C",
  "hiHi": 100,
  "hi": 85,
  "lo": 15,
  "loLo": 5
}
```

### 4.4 Alarm Limits

| Sensor Type | Unit | HiHi | Hi | Lo | LoLo |
|---|---|---|---|---|---|
| temperature | °C | 100 | 85 | 15 | 5 |
| pressure | bar | 15 | 11 | 0.5 | 0.2 |
| vibration | mm/s | 10 | 6 | — | — |

### 4.5 Tag Naming Convention

`M{number}_{TYPE}` — e.g., `M001_TEMP`, `M015_PRESS`, `M030_VIB`

### 4.6 Alert Shelving

New endpoint for ISA-18.2 alarm shelving:

| Method | Path | Body | Description |
|---|---|---|---|
| `PATCH` | `/api/alerts/:id/shelve` | `{ "minutes": 30 }` | Suppress alert for N minutes |

---

## 5. SCADA Dashboard Views

### 5.1 Tab Navigation

The dashboard now has three tabs:

| Tab | Component | Description |
|---|---|---|
| Monitor | `TagBrowser` + `MachineMonitor` | Two-column layout: tag browser (left) for machine selection, per-machine charts + start/stop controls (right) |
| Process View | `ProcessView` | SVG synoptic of factory floor |
| Alarms | `AlarmManager` | Enhanced alarm list with shelving |

The "Alarms" tab shows an active alarm count badge when there are unacknowledged alerts. The Monitor tab also includes the AlertList and RulesManager below the main content.

### 5.2 Process View (Synoptic)

**File**: `dashboard/src/components/ProcessView.jsx`

An SVG-based synoptic view of the factory floor:

- Machines rendered as rectangles grouped by cluster
- Color-coded by status: green (normal), yellow (warning), red (alarm), gray (offline)
- Live sensor values overlaid on each machine box (T/P/V)
- Quality code shown for each sensor
- Legend at the bottom

Status thresholds:
- **alarm**: any sensor value >= HiHi limit
- **warning**: any sensor value >= Hi limit
- **normal**: all values within limits
- **offline**: no data received

### 5.3 Alarm Manager

**File**: `dashboard/src/components/AlarmManager.jsx`

Enhanced alarm management following ISA-18.2 concepts:

- **Severity counts banner**: Critical / Warning / Ack'd / Shelved counts
- **State badges**: ACTIVE, ACK, SHELVED
- **Actions**: Acknowledge, Shelve (30 minutes)
- **Sorting**: Active alerts first, then acknowledged
- Shows `nodeId` and `source` when present

### 5.4 Tag Browser

**File**: `dashboard/src/components/TagBrowser.jsx`

Tree view of the OPC UA address space with machine selection support:

```
IIoTFactory (90 tags)
 ├─ ▶ cluster-A (10 machines)
 │    ├─ ▶ machine-001 (3 sensors)  ← click to select, highlighted when selected
 │    │    ├─ M001_TEMP   72.45 °C  [Good]    NodeId: ns=1;s=machine-001.temperature
 │    │    ├─ M001_PRESS   5.32 bar  [Good]    LoLo: 0.2 | Lo: 0.5 | Hi: 11 | HiHi: 15
 │    │    └─ M001_VIB     2.10 mm/s [Good]
 │    └─ ...
 ├─ ▶ cluster-B (10 machines)
 └─ ▶ cluster-C (10 machines)
```

- Expandable/collapsible nodes (clusters, machines)
- Clicking a machine selects it and populates the MachineMonitor panel
- Selected machine highlighted with `tag-tree__node--selected` class
- Live values with engineering units
- Quality badges (color-coded: green=Good, orange=Uncertain, red=Bad)
- NodeId and alarm limits shown per tag
- Data fetched from `/api/tags` via `useTags` hook

### 5.5 Machine Monitor

**File**: `dashboard/src/components/MachineMonitor.jsx`

Per-machine detail panel shown in the right column of the Monitor tab:

- Charts (SensorChart) for the selected machine's temperature, pressure, vibration
- Start/Stop control buttons sending commands via `POST /api/machines/:id/start|stop` → MQTT
- Empty state placeholder when no machine is selected

### 5.6 Updated Hook: `useSensorData`

Added `machineValues` state tracking latest values per-machine (keyed by `machineId` then `sensorType`). Added `machineHistory` tracking per-machine time-series for charts. This powers the Monitor tab, Process View, and Tag Browser with live data.

### 5.7 New Files

| File | Purpose |
|---|---|
| `dashboard/src/components/ProcessView.jsx` | SVG synoptic factory view |
| `dashboard/src/components/AlarmManager.jsx` | Alarm list with shelving |
| `dashboard/src/components/TagBrowser.jsx` | OPC UA address space tree with machine selection |
| `dashboard/src/components/MachineMonitor.jsx` | Per-machine charts + start/stop controls |
| `dashboard/src/hooks/useTags.js` | Fetches `/api/tags` |
| `api/src/routes/tags.js` | Tag registry REST endpoint |
| `api/src/mqttClient.js` | MQTT client singleton for command publishing |
| `opcua-server/src/mqttCommandHandler.js` | MQTT listener for start/stop commands |

### 5.8 Modified Files

| File | Change |
|---|---|
| `dashboard/src/App.jsx` | 3 tabs (Monitor, Process View, Alarms), two-column Monitor layout |
| `dashboard/src/App.css` | Styles for monitor layout, machine monitor, tag selection, start/stop buttons |
| `dashboard/src/hooks/useSensorData.js` | Added `machineValues` + `machineHistory` tracking |
| `api/src/index.js` | Mount `/api/tags` + `/api/machines` routes |
| `api/src/routes/alerts.js` | Added `PATCH /api/alerts/:id/shelve` |
| `api/src/routes/machines.js` | MQTT publish for start/stop (replaced 501 stubs) |
| `opcua-server/src/addressSpace.js` | Per-machine intervals (replaced single setInterval) |
| `opcua-server/src/index.js` | Wire MQTT command handler |

---

## 6. Docker Compose

### 6.1 New Services

| # | Service | Image / Build | Container | Port | Role |
|---|---|---|---|---|---|
| 17 | `mosquitto` | eclipse-mosquitto:2 | iiot-mosquitto | 1883 | MQTT broker (machine commands) |
| 18 | `opcua-server` | ./opcua-server | iiot-opcua-server | 4840 | OPC UA server |
| 19 | `opcua-gateway` | ./opcua-gateway | iiot-opcua-gateway | 3004 | OPC UA → Kafka gateway |
| 20 | `opcua-gateway-dapr` | daprio/daprd:1.16.9 | iiot-opcua-gateway-dapr | 3500 | Dapr sidecar |

### 6.2 Startup Dependencies

```mermaid
graph LR
    MQTT["mosquitto"] -->|started| OPCUA_SRV["opcua-server"]
    MQTT -->|started| API["api"]
    OPCUA_SRV -->|started| OPCUA_GW["opcua-gateway"]
    KFK["kafka"] -->|healthy| OPCUA_GW
    OPCUA_GW --> OPCUA_GW_DAPR["opcua-gateway-dapr"]
```

### 6.3 Sidecar Configuration

| App ID | App Port | Dapr Components Used |
|---|---|---|
| `opcua-gateway` | 3004 | `sensor-pubsub` (publish: sensor-data) |

---

## 7. OPC UA Concepts Reference

Key concepts this feature teaches, mapped to where you learn them:

| Concept | Where You Learn It |
|---|---|
| OPC UA Information Model (nodes, objects, variables) | `addressSpace.js` |
| Namespaces and NodeIds (ns=0 standard, ns=1 application) | Address space builder, tag registry |
| Browse / Read / Subscribe services | Gateway discovery + subscriptions |
| DataValue (value + quality + timestamps) | Gateway data mapping, enriched data model |
| MonitoredItems and Subscriptions | Gateway client code |
| StatusCode / Quality (Good / Uncertain / Bad) | `qualityCode` field throughout pipeline |
| SCADA Tag-based addressing | Tag registry API (`/api/tags`) |
| SCADA Process/Synoptic View (HMI) | ProcessView component |
| SCADA Alarm Management (ISA-18.2) | AlarmManager with states + shelving |
| Historical Trending | Already exists (InfluxDB + Recharts) |
| Gateway pattern (OT → IT) | OPC UA Gateway → Kafka |
| MQTT Command/Control | `mqttCommandHandler.js`, API machine routes |
| Per-machine Simulation Control | `addressSpace.js` per-machine intervals |

---

## 8. All Files Changed

| File | Action |
|---|---|
| `opcua-server/package.json` | **New** |
| `opcua-server/Dockerfile` | **New** |
| `opcua-server/machines.json` | **New** (copy of simulator config) |
| `opcua-server/src/index.js` | **New** — server init with hostname config |
| `opcua-server/src/addressSpace.js` | **New** — information model builder |
| `opcua-server/src/sensorSimulation.js` | **New** — sensor value generator |
| `opcua-gateway/package.json` | **New** |
| `opcua-gateway/Dockerfile` | **New** |
| `opcua-gateway/src/index.js` | **New** — client lifecycle, monitored items |
| `opcua-gateway/src/discovery.js` | **New** — address space browsing |
| `api/src/routes/tags.js` | **New** — tag registry endpoint |
| `api/machines.json` | **New** (copy for tag registry access) |
| `simulator/sensorGenerator.js` | **Edit** — added OPC UA fields |
| `consumer/index.js` | **Edit** — added InfluxDB tags |
| `rule-engine/src/evaluator.js` | **Edit** — added OPC UA fields to alerts |
| `api/src/index.js` | **Edit** — mount `/api/tags` |
| `api/src/routes/alerts.js` | **Edit** — added shelve endpoint |
| `dashboard/src/App.jsx` | **Rewrite** — tab navigation |
| `dashboard/src/App.css` | **Edit** — new component styles |
| `dashboard/src/hooks/useSensorData.js` | **Edit** — added `machineValues` |
| `dashboard/src/hooks/useTags.js` | **New** |
| `dashboard/src/components/ProcessView.jsx` | **New** |
| `dashboard/src/components/AlarmManager.jsx` | **New** |
| `dashboard/src/components/TagBrowser.jsx` | **New** |
| `api/src/routes/machines.js` | **Edit** — MQTT publish for start/stop commands |
| `api/src/mqttClient.js` | **New** — MQTT client singleton |
| `opcua-server/src/mqttCommandHandler.js` | **New** — MQTT command listener |
| `dashboard/src/components/MachineMonitor.jsx` | **New** — per-machine charts + start/stop |
| `docker-compose.yaml` | **Edit** — added mosquitto service, MQTT_BROKER_URL env vars |

---

## 9. Test / Verification — Step by Step

### Step 1: Build and start the full stack

```bash
docker compose up --build -d
```

Wait for all containers to be healthy:

```bash
docker compose ps
```

> All services should show `Up` or `Exited (0)` (for init containers). Expect **17 services** total (includes mosquitto).

### Step 2: Verify OPC UA Server is running

```bash
docker logs iiot-opcua-server
```

Expected output:
```
Address space built: 90 sensor variables
OPC UA Server started on opc.tcp://opcua-server:4840/UA/IIoTServer
  Port: 4840
  Resource path: /UA/IIoTServer
  Machines: 30
  Clusters: 3
Sensor simulation started (interval: 2000ms)
MQTT connected to mqtt://mosquitto:1883
Subscribed to factory/commands/+
--- OPC UA Server running, press Ctrl+C to stop ---
```

> No "Cannot find suitable endpoints" error should appear.

### Step 3: Browse the address space with an external client

```bash
npx opcua-commander -e opc.tcp://localhost:4840/UA/IIoTServer
```

> Navigate: Root > Objects > IIoTFactory > cluster-A > machine-001 > temperature
> You should see live values updating. This is the **OPC UA information model** in action.

Alternatively, if UaExpert is installed, connect to `opc.tcp://localhost:4840/UA/IIoTServer`.

### Step 4: Verify OPC UA Gateway is connected and publishing

```bash
docker logs iiot-opcua-gateway
```

Expected output:
```
OPC UA Gateway health endpoint on port 3004
Connecting to OPC UA server: opc.tcp://opcua-server:4840/UA/IIoTServer
Connected to OPC UA server
OPC UA session created
Discovered 90 sensor nodes via browse
Subscription created (publishingInterval: 1000ms)
Monitoring 90 sensor nodes
Stats: 50 published, 0 errors
```

> Verify the gateway is discovering all 90 nodes (30 machines × 3 sensors) and publishing without errors.

### Step 5: Check Kafka has messages from OPC UA

```bash
docker exec iiot-kafka /opt/kafka/bin/kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 \
  --topic sensor-data \
  --from-latest \
  --max-messages 10 2>/dev/null | head -10
```

> Messages should all have `"source":"opcua"` with `nodeId`, `qualityCode`, `sourceTimestamp`, and `serverTimestamp` fields.

### Step 6: Verify enriched data in InfluxDB

```bash
docker exec iiot-influxdb influx query '
  from(bucket: "sensors")
    |> range(start: -2m)
    |> filter(fn: (r) => r._measurement == "sensor_reading")
    |> filter(fn: (r) => r.source == "opcua")
    |> limit(n: 5)
' --org iiot-poc --token my-super-secret-token
```

> Should return rows with `node_id`, `quality_code`, and `source` tags populated.

Verify source tag is `opcua`:

```bash
docker exec iiot-influxdb influx query '
  from(bucket: "sensors")
    |> range(start: -2m)
    |> filter(fn: (r) => r._measurement == "sensor_reading")
    |> group(columns: ["source"])
    |> count()
' --org iiot-poc --token my-super-secret-token
```

> Should show counts only for `opcua` source.

### Step 7: Verify alerts include OPC UA fields

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval '
  db.alerts.find({}, { nodeId: 1, qualityCode: 1, source: 1, type: 1 }).sort({ timestamp: -1 }).limit(5).pretty()
'
```

> Alerts should have `nodeId`, `qualityCode`, and `source: "opcua"` fields.

### Step 8: Test the Tag Registry API

```bash
curl -s http://localhost:3002/api/tags | jq '.count'
```

> Should return `90` (30 machines × 3 sensors).

```bash
curl -s http://localhost:3002/api/tags | jq '.data[0]'
```

> Should return a tag with `tagName`, `nodeId`, `engineeringUnit`, `hiHi`, `hi`, `lo`, `loLo`.

### Step 9: Test alert shelving API

First, get an alert ID:

```bash
ALERT_ID=$(docker exec iiot-mongodb mongosh iiot-alerts --quiet --eval 'db.alerts.findOne({acknowledged: false})._id.str')
echo $ALERT_ID
```

Shelve it:

```bash
curl -s -X PATCH http://localhost:3002/api/alerts/$ALERT_ID/shelve \
  -H "Content-Type: application/json" \
  -d '{"minutes": 30}' | jq .
```

> Should return `{ "success": true, "message": "Alert shelved until ..." }`.

Verify:

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval "
  db.alerts.findOne({ _id: ObjectId('$ALERT_ID') }, { shelved: 1, shelvedUntil: 1 })
"
```

> Should show `shelved: true` and `shelvedUntil` set to 30 minutes in the future.

### Step 10: Dashboard — Process View

Open http://localhost:5173 in a browser.

1. Click the **"Process View"** tab
2. Verify the SVG shows 3 cluster rows (Assembly Line A, Assembly Line B, Paint Shop)
3. Each cluster contains 10 machine boxes
4. Machine boxes are color-coded: green (normal), yellow (warning), red (alarm)
5. Live sensor values (T/P/V) update inside each box
6. Status indicator dots match the color coding

### Step 11: Dashboard — Alarm Manager

1. Click the **"Alarms"** tab
2. Verify the **severity counts banner** shows Critical / Warning / Ack'd / Shelved counts
3. Each alarm shows a **state badge** (ACTIVE, ACK, or SHELVED)
4. Active alarms appear at the top, acknowledged at the bottom
5. Click **"Acknowledge"** on an active alarm → it moves down and shows "ACK" badge
6. Click **"Shelve 30m"** on an active alarm → it shows "SHELVED" badge and becomes dimmed
7. Alarms with OPC UA data show `nodeId` and `source` fields

### Step 12: Dashboard — Monitor Tab

1. Open http://localhost:5173 — the **"Monitor"** tab is selected by default
2. The left column shows the **Tag Browser** tree (IIoTFactory > clusters > machines > sensors)
3. The right column shows an empty state placeholder ("Select a machine...")
4. Click a machine (e.g., `machine-001`) in the tag browser → the right column populates with charts for that machine
5. Charts show per-machine time-series for temperature, pressure, vibration
6. Click **Start**/**Stop** buttons → verify via `docker logs iiot-opcua-server` that the machine simulation starts/stops
7. A stopped machine's sensor values stop updating in the dashboard
8. AlertList and RulesManager are visible below the two-column layout

### Step 13: Dashboard — Tab Badge

1. Wait for some alerts to come in
2. Check the **"Alarms"** tab button shows a red badge with the count of active (unacknowledged) alerts

### Troubleshooting

**OPC UA Server: "Cannot find suitable endpoints"**
- Check that `OPCUA_HOSTNAME` is set to `opcua-server` (the Docker service name)
- The server must advertise a hostname resolvable by the gateway container

**Gateway: "Connection attempt failed"**
- The OPC UA server may not be ready yet; the gateway retries 30 times with 3s intervals
- Check `docker logs iiot-opcua-server` to confirm the server is running

**No `source: "opcua"` messages in Kafka**
- Check `docker logs iiot-opcua-gateway` for errors
- Verify the Dapr sidecar is running: `docker logs iiot-opcua-gateway-dapr`

**Tag registry returns empty array**
- Check that `machines.json` exists in the API container: `docker exec iiot-api ls /app/machines.json`
