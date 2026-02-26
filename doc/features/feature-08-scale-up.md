# Feature 08 — Scale Up to 30 Machines

## Objective

Replace the single-machine simulator with a multi-machine simulator that:
1. **Manages 30 machines** organized into configurable clusters
2. **Accepts start/stop commands** per machine via MQTT command topics
3. **Scopes rules** to specific machines or clusters (while remaining backward-compatible with global rules)

## Prerequisites

- **Features 01–07** completed (full pipeline operational: simulator, bridge, consumer, API, dashboard, rule engine)

## Current State

The simulator (`simulator/index.js`) runs a single `setInterval` loop for one machine identified by `FACTORY_ID` (default `factory-1`). It publishes three sensor types to topics `sensors/{factoryId}/{sensorType}`. There is no concept of clusters, no start/stop control, and rules apply globally to all readings of a given `sensorType`.

---

## 1. Machine Registry

### 1.1 Configuration File

**File `simulator/machines.json`**:

A single JSON file defines all clusters and machines. The simulator reads this at startup.

```json
{
  "clusters": [
    {
      "clusterId": "cluster-A",
      "name": "Assembly Line A",
      "description": "Main assembly hall, first floor"
    },
    {
      "clusterId": "cluster-B",
      "name": "Assembly Line B",
      "description": "Main assembly hall, second floor"
    },
    {
      "clusterId": "cluster-C",
      "name": "Paint Shop",
      "description": "Paint and coating area"
    }
  ],
  "machines": [
    {
      "machineId": "machine-001",
      "clusterId": "cluster-A",
      "name": "CNC Mill #1",
      "sensorTypes": ["temperature", "pressure", "vibration"],
      "intervalMs": 2000,
      "enabled": true
    },
    {
      "machineId": "machine-002",
      "clusterId": "cluster-A",
      "name": "CNC Mill #2",
      "sensorTypes": ["temperature", "pressure", "vibration"],
      "intervalMs": 2000,
      "enabled": true
    }
  ]
}
```

The default file ships with 30 machines distributed across 3 clusters (10 per cluster). All machines have the three standard sensor types.

### 1.2 Machine Schema

| Field | Type | Required | Description |
|---|---|---|---|
| `machineId` | string | yes | Unique identifier, e.g. `machine-001` |
| `clusterId` | string | yes | References a cluster defined in the `clusters` array |
| `name` | string | yes | Human-readable name |
| `sensorTypes` | string[] | yes | Subset of `["temperature", "pressure", "vibration"]` |
| `intervalMs` | number | no | Override publish interval (default: 2000) |
| `enabled` | boolean | no | Whether the machine starts publishing on boot (default: `true`) |

### 1.3 Cluster Schema

| Field | Type | Required | Description |
|---|---|---|---|
| `clusterId` | string | yes | Unique identifier, e.g. `cluster-A` |
| `name` | string | yes | Human-readable name |
| `description` | string | no | Free text description |

---

## 2. Multi-Machine Simulator

### 2.1 Architecture

Replace the current single-loop design with a **MachineManager** that:

1. Reads `machines.json` at startup
2. Creates one simulation loop per machine (each with its own `setInterval`)
3. Tracks machine state in a `Map<machineId, { config, intervalHandle, running }>`
4. Subscribes to MQTT command topics for start/stop control

```mermaid
graph TD
    CONFIG["machines.json<br/>(30 machines × 3 clusters)"]
    MGR["MachineManager"]
    M1["Machine Loop<br/>machine-001"]
    M2["Machine Loop<br/>machine-002"]
    MN["Machine Loop<br/>machine-030"]
    MQTT["Mosquitto :1883"]
    CMD["MQTT commands<br/>commands/+/control"]

    CONFIG -->|load| MGR
    MGR --> M1 & M2 & MN
    M1 & M2 & MN -->|publish sensor data| MQTT
    CMD -->|subscribe| MGR
    MGR -->|start/stop| M1 & M2 & MN
```

### 2.2 MQTT Topic Structure Change

**Current**: `sensors/{factoryId}/{sensorType}`

**New**: `sensors/{clusterId}/{machineId}/{sensorType}`

Examples:
- `sensors/cluster-A/machine-001/temperature`
- `sensors/cluster-B/machine-015/vibration`

> The existing Dapr MQTT binding subscribes to `sensors/#` (wildcard), so no binding config change is needed.

### 2.3 Updated Message Payload

```json
{
  "sensorId": "machine-001-temperature-01",
  "machineId": "machine-001",
  "clusterId": "cluster-A",
  "factoryId": "cluster-A",
  "type": "temperature",
  "value": 72.45,
  "unit": "°C",
  "timestamp": "2026-02-26T10:00:00.000Z",
  "isAnomaly": false
}
```

Changes from current payload:
- **Added** `machineId` — the machine that produced this reading
- **Added** `clusterId` — the cluster this machine belongs to
- `factoryId` kept for backward compatibility, set equal to `clusterId`
- `sensorId` uses `machineId` as prefix instead of `factoryId`

### 2.4 Simulator File Structure

```
simulator/
├── package.json
├── machines.json          # Machine/cluster configuration (new)
├── index.js               # Entry point — loads config, creates MachineManager
├── machineManager.js      # Manages all machine loops + MQTT command handling (new)
└── sensorGenerator.js     # Pure function: generateReading(sensor, machineId, clusterId) (new)
```

### 2.5 Startup Behavior

1. Connect to MQTT broker
2. Load and validate `machines.json`
3. Subscribe to `commands/+/control` for start/stop commands
4. Subscribe to `status/request` for status queries
5. For each machine with `enabled: true`, start its simulation loop
6. Log summary: `Started 28/30 machines (2 disabled) across 3 clusters`

### 2.6 Graceful Shutdown

On `SIGINT` / `SIGTERM`:
1. Clear all `setInterval` handles
2. Publish offline status for each running machine to `status/{machineId}`
3. Disconnect from MQTT

---

## 3. Start / Stop Commands via MQTT

### 3.1 Command Topic

**Topic**: `commands/{machineId}/control`

The simulator subscribes to `commands/+/control` (single-level wildcard) to receive commands for any machine.

### 3.2 Command Payloads

**Start a machine:**
```json
{
  "command": "start"
}
```

**Stop a machine:**
```json
{
  "command": "stop"
}
```

### 3.3 Behavior

| Command | Current State | Action |
|---|---|---|
| `start` | stopped | Start the `setInterval` loop; begin publishing sensor data |
| `start` | running | No-op; log warning |
| `stop` | running | Clear the `setInterval` handle; stop publishing |
| `stop` | stopped | No-op; log warning |

### 3.4 Status Reporting

After processing any command, the simulator publishes the machine's current status:

**Topic**: `status/{machineId}`

```json
{
  "machineId": "machine-001",
  "clusterId": "cluster-A",
  "status": "running",
  "timestamp": "2026-02-26T10:00:00.000Z"
}
```

Valid `status` values: `"running"`, `"stopped"`.

### 3.5 Bulk Commands (optional, later)

A future enhancement could support cluster-level commands on `commands/cluster/{clusterId}/control` to start/stop all machines in a cluster at once. This is out of scope for the initial implementation but the architecture should not preclude it.

---

## 4. Rule Scoping

### 4.1 Extended Rule Schema

Add two optional fields to the rule document in MongoDB (`iiot-alerts.rules`):

```json
{
  "ruleId": "rule-temp-high",
  "name": "High Temperature Alert",
  "sensorType": "temperature",
  "condition": { "operator": "gt", "value": 85 },
  "severity": "critical",
  "message": "Temperature exceeds {threshold} {unit}",
  "enabled": true,
  "machineIds": ["machine-001", "machine-002"],
  "clusterIds": [],
  "createdAt": "2026-02-26T00:00:00.000Z",
  "updatedAt": "2026-02-26T00:00:00.000Z"
}
```

| New Field | Type | Default | Description |
|---|---|---|---|
| `machineIds` | string[] | `[]` | Apply this rule only to these machines. Empty = not filtered by machine. |
| `clusterIds` | string[] | `[]` | Apply this rule only to machines in these clusters. Empty = not filtered by cluster. |

### 4.2 Scoping Logic

The rule engine evaluates scope before checking the condition:

```
for each rule matching reading.type:
  if rule.machineIds is non-empty AND reading.machineId NOT in rule.machineIds → skip
  if rule.clusterIds is non-empty AND reading.clusterId NOT in rule.clusterIds → skip
  evaluate condition as before
```

Rules with both `machineIds` and `clusterIds` empty are **global** — they apply to all machines (backward-compatible with existing rules).

### 4.3 Backward Compatibility

- Existing rules (seeded by `seed.js`) have no `machineIds` or `clusterIds` fields.
- The rule engine treats missing/empty/undefined arrays as "global scope".
- No migration needed — existing rules continue to work unchanged.

### 4.4 Seed Updates

Update `rule-engine/src/seed.js` to add scope examples:

| Rule ID | Scope | Description |
|---|---|---|
| `rule-temp-high` | global (no scope) | Unchanged — applies everywhere |
| `rule-pressure-high` | global (no scope) | Unchanged — applies everywhere |
| `rule-vibration-high` | global (no scope) | Unchanged — applies everywhere |
| `rule-temp-critical-cluster-A` | `clusterIds: ["cluster-A"]` | New — extra-strict temperature limit for cluster-A only |

### 4.5 Changes to `evaluator.js`

The `evaluate(reading, rules)` function in `rule-engine/src/evaluator.js` currently receives pre-filtered rules (filtered by `sensorType` in `index.js`). Add scope filtering:

```javascript
function evaluate(reading, rules) {
  const triggered = [];

  for (const rule of rules) {
    // --- NEW: scope check ---
    if (rule.machineIds?.length && !rule.machineIds.includes(reading.machineId)) continue;
    if (rule.clusterIds?.length && !rule.clusterIds.includes(reading.clusterId)) continue;
    // --- end scope check ---

    // existing condition evaluation unchanged
  }
  return triggered;
}
```

### 4.6 Alert Payload Update

The alert document (written to MongoDB and published to Kafka) should include `machineId` and `clusterId`:

```json
{
  "ruleId": "rule-temp-high",
  "sensorId": "machine-001-temperature-01",
  "machineId": "machine-001",
  "clusterId": "cluster-A",
  "factoryId": "cluster-A",
  "type": "temperature",
  "value": 105.3,
  "unit": "°C",
  "threshold": 85,
  "severity": "critical",
  "message": "Temperature exceeds 85 °C",
  "timestamp": "2026-02-26T10:00:00.000Z",
  "createdAt": "2026-02-26T10:00:01.000Z",
  "acknowledged": false
}
```

---

## 5. Infrastructure Changes

### 5.1 Bridge (`bridge/index.js`)

No changes required. The bridge relays the full JSON payload from MQTT to Kafka. The new `machineId` and `clusterId` fields are part of the payload — the bridge is pass-through.

### 5.2 Consumer (`consumer/index.js`)

Update InfluxDB point tags to include machine and cluster dimensions:

```javascript
const point = new Point("sensor_reading")
  .tag("factory", data.factoryId)        // kept for backward compat
  .tag("cluster", data.clusterId)         // NEW
  .tag("machine_id", data.machineId)      // NEW
  .tag("sensor_type", data.type)
  .tag("sensor_id", data.sensorId)
  .floatField("value", data.value)
  .booleanField("is_anomaly", data.isAnomaly)
  .timestamp(new Date(data.timestamp));
```

### 5.3 API (`api/`)

#### New endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/machines` | List all machines and their current status |
| `GET` | `/api/machines/:machineId` | Get a single machine's details and status |
| `POST` | `/api/machines/:machineId/start` | Publish start command to MQTT |
| `POST` | `/api/machines/:machineId/stop` | Publish stop command to MQTT |
| `GET` | `/api/clusters` | List all clusters with machine counts |

#### Updated endpoints

| Endpoint | Change |
|---|---|
| `GET /api/rules` | Return `machineIds` and `clusterIds` in response |
| `POST /api/rules` | Accept `machineIds` and `clusterIds` in body |
| `PUT /api/rules/:id` | Accept `machineIds` and `clusterIds` in body |
| `GET /api/sensors/latest` | Accept optional `?machineId=` and `?clusterId=` query filters |
| `GET /api/sensors/history` | Accept optional `?machineId=` and `?clusterId=` query filters |
| `GET /api/alerts` | Accept optional `?machineId=` and `?clusterId=` query filters |

The API service needs an MQTT client to publish start/stop commands. Add `mqtt` as a dependency.

### 5.4 Dapr Components

No changes to existing components:
- `mqtt-binding.yaml` already subscribes to `sensors/#` — the deeper topic hierarchy is covered by the wildcard.
- `pubsub-kafka.yaml` is unchanged.

### 5.5 Kafka Topics

The existing `sensor-data` topic with 1 partition will work but may become a throughput bottleneck with 30 machines (45 messages/second at 2s intervals × 3 sensors × 30 machines = ~45 msg/s). Consider increasing partitions to 3 or more in `kafka-init`:

```bash
kafka-topics.sh --create --topic sensor-data --partitions 3 --replication-factor 1
```

### 5.6 Docker Compose

No simulator service in Docker Compose. The simulator continues to run standalone outside of containers, as it does today:

```bash
cd simulator && pnpm install && pnpm start
```

This reflects a real-world deployment where IoT devices/simulators live outside the infrastructure stack and connect to the MQTT broker over the network. The simulator connects to Mosquitto on `localhost:1883` (exposed by the compose stack).

---

## 6. Dashboard — Multi-Machine View

The dashboard has been updated to support the multi-machine architecture. Instead of a single-machine view, it now shows a machine table with live values and a detail panel for the selected machine.

### 6.1 Architecture

```
MachineTable (all machines, live values, cluster filter)
    ↓ click row
MachineDetail (gauges, charts, alerts, rules for selected machine)
```

### 6.2 New Hook: `useMachines`

**File**: `dashboard/src/hooks/useMachines.js`

Fetches machine and cluster data from the REST API:

- `GET /api/machines` → `machines[]` (with `clusterName` resolved)
- `GET /api/machines/clusters` → `clusters[]`
- `startMachine(id)` → `POST /api/machines/:id/start`
- `stopMachine(id)` → `POST /api/machines/:id/stop`

### 6.3 Updated Hook: `useSensorData`

State restructured to nest by `machineId`:

| Shape | Before | After |
|---|---|---|
| `latestValues` | `{ temperature: data }` | `{ "machine-001": { temperature: data, ... }, ... }` |
| `history` | `{ temperature: [] }` | `{ "machine-001": { temperature: [], ... }, ... }` |
| `alerts` | flat array | flat array (unchanged — each alert already has `machineId`) |

The WS `sensor:data` messages now key off `data.machineId` to populate the correct bucket. Alert fetch limit bumped from 20 to 50.

### 6.4 New Component: `MachineTable`

**File**: `dashboard/src/components/MachineTable.jsx`

Displays all machines in a table with live sensor values:

- **Columns**: Machine | Cluster | Temp | Pressure | Vibration
- Values read from `latestValues[machineId][type]?.value` (shows "--" if absent)
- Cluster filter `<select>` dropdown in the header
- Clicking a row selects the machine (highlighted with blue left border)

### 6.5 New Component: `MachineDetail`

**File**: `dashboard/src/components/MachineDetail.jsx`

Detail panel for the selected machine, wrapping existing components:

- Header with machine ID, cluster name, and Start/Stop buttons
- 3× `SensorGauge` — showing per-machine latest values
- 3× `SensorChart` — showing per-machine history
- `AlertList` — filtered to alerts matching the selected `machineId`
- `RulesManager` — filtered to global rules + rules scoped to the selected machine or its cluster

### 6.6 Updated App Layout

**File**: `dashboard/src/App.jsx`

New state: `selectedMachineId`, `clusterFilter`

Layout flow:
1. `ConnectionStatus` — WebSocket indicator (unchanged)
2. `MachineTable` — always visible, shows all/filtered machines with live values
3. `MachineDetail` — conditionally rendered when a machine is selected

Data derivation:
- `filteredMachines` = machines filtered by `clusterFilter` (client-side)
- Per-machine values extracted from `latestValues[selectedMachineId]` and `history[selectedMachineId]`
- Alerts filtered: `alerts.filter(a => a.machineId === selectedMachineId)`
- Rules filtered: global rules (empty `machineIds` + `clusterIds`) + rules scoped to the machine or its cluster
- Thresholds built from filtered rules (same logic as before, but scoped)
- Selection auto-clears when cluster filter hides the selected machine

### 6.7 Files Changed

| File | Action |
|---|---|
| `dashboard/src/hooks/useMachines.js` | **New** — machines/clusters fetch + start/stop |
| `dashboard/src/hooks/useSensorData.js` | **Edit** — nest state by machineId |
| `dashboard/src/components/MachineTable.jsx` | **New** — machine table with cluster filter |
| `dashboard/src/components/MachineDetail.jsx` | **New** — detail panel wrapper |
| `dashboard/src/App.jsx` | **Rewrite** — selection state, wire new components |
| `dashboard/src/App.css` | **Edit** — append table + detail styles |

Unchanged: `SensorGauge`, `SensorChart`, `AlertList`, `RulesManager`, `ConnectionStatus`, `useWebSocket`, `useRules`

---

## 7. Migration & Backward Compatibility

| Component | Impact | Migration |
|---|---|---|
| Existing rules in MongoDB | None — missing `machineIds`/`clusterIds` treated as global | No action needed |
| Existing InfluxDB data | Old data lacks `cluster`/`machine_id` tags | Queries should handle missing tags gracefully |
| Existing alert documents | Old alerts lack `machineId`/`clusterId` | Queries should handle missing fields gracefully |
| MQTT topic format | Changes from 3 segments to 4 | Bridge is payload-pass-through, no change needed |
| Consumer InfluxDB writes | New tags added | Old data queryable, new data has richer dimensions |

---

## Files Modified

| File | Change |
|---|---|
| `simulator/index.js` | Rewrite: load machines.json, create MachineManager |
| `simulator/machineManager.js` | **New**: machine loop management, MQTT command handling |
| `simulator/sensorGenerator.js` | **New**: pure function extracted from current `generateReading` |
| `simulator/machines.json` | **New**: 30-machine configuration across 3 clusters |
| `simulator/package.json` | No new dependencies (already uses `mqtt`) |
| `rule-engine/src/evaluator.js` | Add scope filtering (machineIds, clusterIds) |
| `rule-engine/src/seed.js` | Add scoped rule examples |
| `consumer/index.js` | Add `cluster` and `machine_id` InfluxDB tags |
| `api/src/routes/sensors.js` | Add `machineId`/`clusterId` query filters |
| `api/src/routes/rules.js` | Accept/return `machineIds`/`clusterIds` |
| `api/src/routes/machines.js` | **New**: machine listing and start/stop endpoints |
| `api/package.json` | Add `mqtt` dependency |
| `docker-compose.yaml` | No changes (simulator stays standalone) |
| `dapr/components/` | No changes |
| `dashboard/src/hooks/useMachines.js` | **New**: machines/clusters fetch + start/stop commands |
| `dashboard/src/hooks/useSensorData.js` | Nest state by machineId, bump alert limit to 50 |
| `dashboard/src/components/MachineTable.jsx` | **New**: machine table with cluster filter and live values |
| `dashboard/src/components/MachineDetail.jsx` | **New**: detail panel wrapping gauges, charts, alerts, rules |
| `dashboard/src/App.jsx` | Rewrite: machine selection state, wire MachineTable + MachineDetail |
| `dashboard/src/App.css` | Append machine-table and machine-detail styles |

---

## Test / Verification

### Start the stack

```bash
docker compose up --build
```

### Verify 30 machines publishing

```bash
docker exec iiot-mosquitto mosquitto_sub -t "sensors/#" -v
```

> Messages should appear from 30 machines across 3 clusters, e.g.:
> `sensors/cluster-A/machine-001/temperature {"machineId":"machine-001",...}`

### Stop a machine

```bash
docker exec iiot-mosquitto mosquitto_pub -t "commands/machine-005/control" \
  -m '{"command":"stop"}'
```

> Machine-005 should stop publishing. Verify with:

```bash
docker exec iiot-mosquitto mosquitto_sub -t "status/machine-005" -C 1
```

> Should show `{"machineId":"machine-005","status":"stopped",...}`

### Start a machine

```bash
docker exec iiot-mosquitto mosquitto_pub -t "commands/machine-005/control" \
  -m '{"command":"start"}'
```

> Machine-005 should resume publishing.

### Verify scoped rules

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval '
  db.rules.insertOne({
    ruleId: "rule-temp-cluster-A-only",
    name: "Cluster A Temperature Alert",
    sensorType: "temperature",
    condition: { operator: "gt", value: 70 },
    severity: "warning",
    message: "Cluster A temperature exceeds {threshold} {unit}",
    enabled: true,
    machineIds: [],
    clusterIds: ["cluster-A"],
    createdAt: new Date(),
    updatedAt: new Date()
  })
'
```

> Alerts should only trigger for machines in `cluster-A`. Verify:

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval '
  db.alerts.find({ ruleId: "rule-temp-cluster-A-only" }).limit(5).pretty()
'
```

> All returned alerts should have `clusterId: "cluster-A"`.

### Verify InfluxDB tags

```bash
docker exec iiot-influxdb influx query '
  from(bucket: "sensors")
    |> range(start: -5m)
    |> filter(fn: (r) => r._measurement == "sensor_reading")
    |> group(columns: ["cluster", "machine_id"])
    |> count()
' --org iiot-poc --token my-super-secret-token
```

> Should show counts grouped by cluster and machine_id with 30 distinct machine IDs across 3 clusters.

### Verify backward compatibility

Existing rules (without `machineIds`/`clusterIds`) should continue to fire alerts for all machines:

```bash
docker exec iiot-mongodb mongosh iiot-alerts --eval '
  db.alerts.distinct("machineId", { ruleId: "rule-temp-high" })
'
```

> Should show machine IDs from all clusters.
