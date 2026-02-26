# Feature 05 — REST API + WebSocket (with Dapr)

## Objective

Create an Express API that:
1. **REST**: exposes sensor data (InfluxDB), alerts (MongoDB), and rules CRUD (MongoDB)
2. **WebSocket**: pushes new data and alerts in real-time to connected clients via Dapr pub/sub

### REST Endpoints

| Method | Route                     | Description                              |
|--------|---------------------------|------------------------------------------|
| GET    | `/api/sensors/latest`     | Latest value of each sensor              |
| GET    | `/api/sensors/history`    | Sensor history (query params)            |
| GET    | `/api/alerts`             | List of recent alerts                    |
| PATCH  | `/api/alerts/:id/ack`     | Acknowledge an alert                     |
| GET    | `/api/rules`              | List all threshold rules                 |
| POST   | `/api/rules`              | Create a new rule                        |
| PUT    | `/api/rules/:id`          | Update an existing rule                  |
| DELETE | `/api/rules/:id`          | Delete a rule                            |
| GET    | `/api/health`             | Health check                             |

### WebSocket Events

| Event             | Direction        | Payload                        |
|-------------------|------------------|--------------------------------|
| `sensor:data`     | Server → Client  | New sensor reading             |
| `sensor:alert`    | Server → Client  | New alert from rule engine     |
| `ping` / `pong`   | Client ↔ Server | Heartbeat (client sends `{ type: "ping" }`, server replies `{ event: "pong" }`) |

## Prerequisites

- **Features 01-04** completed (InfluxDB and MongoDB populated with data)
- **Feature 07** running (rule engine publishing alerts)

## File Structure

```
api/
├── package.json
└── src/
    ├── index.js
    ├── routes/
    │   ├── sensors.js
    │   ├── alerts.js
    │   └── rules.js
    └── ws/
        └── handler.js
```

## API Architecture

```mermaid
graph TB
    CLIENT["React Dashboard"]

    subgraph Express Server
        REST["REST Routes"]
        RULES_REST["Rules CRUD"]
        WS["WebSocket Server"]
        DAPR_SUB["Dapr Subscriber"]
    end

    subgraph Data Sources
        INFLUX["InfluxDB"]
        MONGO["MongoDB<br/>(alerts + rules)"]
    end

    subgraph Dapr Sidecar
        DAPR["Dapr HTTP<br/>:3500"]
    end

    CLIENT -->|"GET /api/sensors/*"| REST
    CLIENT -->|"GET /api/alerts"| REST
    CLIENT -->|"PATCH /api/alerts/:id/ack"| REST
    CLIENT -->|"GET/POST/PUT/DELETE /api/rules"| RULES_REST
    CLIENT <-->|"ws://host/ws"| WS

    REST --> INFLUX
    REST --> MONGO
    RULES_REST --> MONGO
    DAPR -->|"POST /sensor-data<br/>POST /alerts"| DAPR_SUB
    DAPR_SUB -->|"sensor:data<br/>sensor:alert"| WS
    WS --> CLIENT
```

## Step-by-Step Tutorial

### Step 1 — Initialize the project

```bash
mkdir -p api/src/routes api/src/ws
cd api
npm init -y
npm install express cors ws @influxdata/influxdb-client mongodb
```

### Step 2 — Package file

**File `api/package.json`**:

```json
{
  "name": "iiot-api",
  "version": "1.0.0",
  "description": "REST API + WebSocket for IIoT POC (Dapr pub/sub)",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js"
  },
  "dependencies": {
    "@influxdata/influxdb-client": "^1.35.0",
    "cors": "^2.8.6",
    "express": "^5.2.1",
    "mongodb": "^7.1.0",
    "ws": "^8.19.0"
  }
}
```

> No `kafkajs` dependency — real-time data comes via Dapr pub/sub HTTP callbacks.

### Step 3 — Sensor routes (InfluxDB)

**File `api/src/routes/sensors.js`**:

```javascript
const { Router } = require("express");
const { InfluxDB } = require("@influxdata/influxdb-client");

const router = Router();

// --- InfluxDB configuration ---
const influxClient = new InfluxDB({
  url: process.env.INFLUX_URL || "http://localhost:8086",
  token: process.env.INFLUX_TOKEN || "my-super-secret-token",
});
const queryApi = influxClient.getQueryApi(
  process.env.INFLUX_ORG || "iiot-poc"
);

// GET /api/sensors/latest — Latest values for each sensor
router.get("/latest", async (req, res) => {
  try {
    const query = `
      from(bucket: "sensors")
        |> range(start: -5m)
        |> filter(fn: (r) => r._measurement == "sensor_reading")
        |> filter(fn: (r) => r._field == "value")
        |> group(columns: ["sensor_type"])
        |> last()
    `;

    const results = [];
    await new Promise((resolve, reject) => {
      queryApi.queryRows(query, {
        next(row, tableMeta) {
          results.push(tableMeta.toObject(row));
        },
        error: reject,
        complete: resolve,
      });
    });

    const latest = results.map((r) => ({
      sensorType: r.sensor_type,
      factory: r.factory,
      sensorId: r.sensor_id,
      value: r._value,
      timestamp: r._time,
    }));

    res.json({ data: latest });
  } catch (err) {
    console.error("Error /sensors/latest:", err.message);
    res.status(500).json({ error: "InfluxDB read error" });
  }
});

// GET /api/sensors/history?type=temperature&range=1h
router.get("/history", async (req, res) => {
  try {
    const { type = "temperature", range = "1h" } = req.query;

    // Validate range parameter (prevent Flux injection)
    const validRanges = ["5m", "15m", "30m", "1h", "6h", "24h"];
    const safeRange = validRanges.includes(range) ? range : "1h";

    const validTypes = ["temperature", "pressure", "vibration"];
    const safeType = validTypes.includes(type) ? type : "temperature";

    const query = `
      from(bucket: "sensors")
        |> range(start: -${safeRange})
        |> filter(fn: (r) => r._measurement == "sensor_reading")
        |> filter(fn: (r) => r.sensor_type == "${safeType}")
        |> filter(fn: (r) => r._field == "value")
        |> aggregateWindow(every: 10s, fn: mean, createEmpty: false)
    `;

    const results = [];
    await new Promise((resolve, reject) => {
      queryApi.queryRows(query, {
        next(row, tableMeta) {
          results.push(tableMeta.toObject(row));
        },
        error: reject,
        complete: resolve,
      });
    });

    const history = results.map((r) => ({
      value: Math.round(r._value * 100) / 100,
      timestamp: r._time,
    }));

    res.json({ type: safeType, range: safeRange, data: history });
  } catch (err) {
    console.error("Error /sensors/history:", err.message);
    res.status(500).json({ error: "InfluxDB read error" });
  }
});

module.exports = router;
```

### Step 4 — Alert routes (MongoDB)

**File `api/src/routes/alerts.js`**:

```javascript
const { Router } = require("express");
const { MongoClient, ObjectId } = require("mongodb");

const router = Router();

// --- MongoDB connection ---
let alertsCollection;

async function initMongo() {
  const url = process.env.MONGO_URL || "mongodb://localhost:27017";
  const client = new MongoClient(url);
  await client.connect();
  const db = client.db(process.env.MONGO_DB || "iiot-alerts");
  alertsCollection = db.collection("alerts");
  console.log("API connected to MongoDB (alerts)");
  return db;
}

// GET /api/alerts?severity=critical&limit=20
router.get("/", async (req, res) => {
  try {
    const { severity, limit = "20", acknowledged } = req.query;
    const filter = {};

    if (severity) filter.severity = severity;
    if (acknowledged !== undefined) filter.acknowledged = acknowledged === "true";

    const alerts = await alertsCollection
      .find(filter)
      .sort({ timestamp: -1 })
      .limit(parseInt(limit, 10))
      .toArray();

    res.json({ data: alerts, count: alerts.length });
  } catch (err) {
    console.error("Error /alerts:", err.message);
    res.status(500).json({ error: "MongoDB read error" });
  }
});

// PATCH /api/alerts/:id/ack — Acknowledge an alert
router.patch("/:id/ack", async (req, res) => {
  try {
    const result = await alertsCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      {
        $set: {
          acknowledged: true,
          acknowledgedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: "Alert not found" });
    }

    res.json({ success: true, message: "Alert acknowledged" });
  } catch (err) {
    console.error("Error /alerts/:id/ack:", err.message);
    res.status(500).json({ error: "MongoDB update error" });
  }
});

module.exports = { router, initMongo };
```

### Step 5 — Rules routes (MongoDB)

**File `api/src/routes/rules.js`**:

```javascript
const { Router } = require("express");
const { ObjectId } = require("mongodb");

const router = Router();

let rulesCollection;

function initRules(db) {
  rulesCollection = db.collection("rules");
  console.log("API connected to MongoDB (rules)");
}

// GET /api/rules — List all rules
router.get("/", async (req, res) => {
  try {
    const rules = await rulesCollection.find().sort({ sensorType: 1 }).toArray();
    res.json({ data: rules, count: rules.length });
  } catch (err) {
    console.error("Error GET /rules:", err.message);
    res.status(500).json({ error: "MongoDB read error" });
  }
});

// POST /api/rules — Create a new rule
router.post("/", async (req, res) => {
  try {
    const { ruleId, name, sensorType, condition, severity, message, enabled } = req.body;

    const rule = {
      ruleId,
      name,
      sensorType,
      condition,
      severity: severity || "warning",
      message: message || "",
      enabled: enabled !== false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await rulesCollection.insertOne(rule);
    res.status(201).json({ data: { ...rule, _id: result.insertedId } });
  } catch (err) {
    console.error("Error POST /rules:", err.message);
    res.status(500).json({ error: "MongoDB write error" });
  }
});

// PUT /api/rules/:id — Update a rule
router.put("/:id", async (req, res) => {
  try {
    const updates = { ...req.body, updatedAt: new Date() };
    delete updates._id; // prevent overwriting _id

    const result = await rulesCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: updates }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: "Rule not found" });
    }

    res.json({ success: true, message: "Rule updated" });
  } catch (err) {
    console.error("Error PUT /rules/:id:", err.message);
    res.status(500).json({ error: "MongoDB update error" });
  }
});

// DELETE /api/rules/:id — Delete a rule
router.delete("/:id", async (req, res) => {
  try {
    const result = await rulesCollection.deleteOne({
      _id: new ObjectId(req.params.id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: "Rule not found" });
    }

    res.json({ success: true, message: "Rule deleted" });
  } catch (err) {
    console.error("Error DELETE /rules/:id:", err.message);
    res.status(500).json({ error: "MongoDB delete error" });
  }
});

module.exports = { router, initRules };
```

### Step 6 — WebSocket handler (via Dapr pub/sub)

**File `api/src/ws/handler.js`**:

```javascript
function setupWebSocket(wss) {
  function broadcast(event, data) {
    const payload = JSON.stringify({ event, data });
    wss.clients.forEach((client) => {
      if (client.readyState === 1) {
        // WebSocket.OPEN
        client.send(payload);
      }
    });
  }

  // Connection management
  wss.on("connection", (ws) => {
    console.log(`WS client connected (total: ${wss.clients.size})`);

    // Heartbeat: respond to ping with pong
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw);
        if (msg.type === "ping") {
          ws.send(JSON.stringify({ event: "pong" }));
        }
      } catch { /* ignore non-JSON */ }
    });

    ws.on("close", () => {
      console.log(`WS client disconnected (total: ${wss.clients.size})`);
    });
  });

  // Return broadcast function for use in Dapr subscription routes
  return { broadcast };
}

module.exports = { setupWebSocket };
```

> No `kafkajs` import — the WebSocket handler receives data from Dapr pub/sub routes registered on the Express app (see Step 7).

### Step 7 — Main entry point

**File `api/src/index.js`**:

```javascript
const express = require("express");
const cors = require("cors");
const http = require("http");
const { WebSocketServer } = require("ws");
const sensorsRouter = require("./routes/sensors");
const { router: alertsRouter, initMongo } = require("./routes/alerts");
const { router: rulesRouter, initRules } = require("./routes/rules");
const { setupWebSocket } = require("./ws/handler");

const PORT = process.env.PORT || 3002;

async function start() {
  const app = express();

  // Middleware
  app.use(cors());
  app.use(express.json({ type: "*/*" }));

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", uptime: process.uptime() });
  });

  // Routes
  app.use("/api/sensors", sensorsRouter);
  app.use("/api/alerts", alertsRouter);
  app.use("/api/rules", rulesRouter);

  // Initialize MongoDB
  const db = await initMongo();
  initRules(db);

  // Create HTTP server and WebSocket
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });

  // Set up WebSocket
  const { broadcast } = setupWebSocket(wss);

  // --- Dapr subscription declaration ---
  app.get("/dapr/subscribe", (req, res) => {
    res.json([
      {
        pubsubname: "sensor-pubsub",
        topic: "sensor-data",
        route: "/sensor-data",
      },
      {
        pubsubname: "sensor-pubsub",
        topic: "alerts",
        route: "/alerts-sub",
      },
    ]);
  });

  // --- Dapr pub/sub handlers ---
  // Dapr wraps payloads in a CloudEvents envelope; unwrap with fallback.
  // Sensor data → broadcast to WebSocket clients
  app.post("/sensor-data", (req, res) => {
    const sensorData = req.body.data || req.body;
    broadcast("sensor:data", sensorData);
    res.json({ status: "SUCCESS" });
  });

  // Alerts from rule engine → broadcast to WebSocket clients
  app.post("/alerts-sub", (req, res) => {
    const alertData = req.body.data || req.body;
    broadcast("sensor:alert", alertData);
    res.json({ status: "SUCCESS" });
  });

  server.listen(PORT, () => {
    console.log(`API started on http://localhost:${PORT}`);
    console.log(`  REST: http://localhost:${PORT}/api`);
    console.log(`  WS:   ws://localhost:${PORT}/ws`);
    console.log("  Dapr pub/sub: sensor-data + alerts topics");
  });
}

start().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
```

### Step 8 — Docker Compose service

Add the API and its Dapr sidecar to `docker-compose.yml`:

```yaml
  # API service
  api:
    build: ./api
    container_name: iiot-api
    ports:
      - "3002:3002"
    depends_on:
      kafka:
        condition: service_healthy
      influxdb:
        condition: service_started
      mongodb:
        condition: service_healthy
    environment:
      PORT: "3002"
      INFLUX_URL: "http://influxdb:8086"
      INFLUX_TOKEN: "my-super-secret-token"
      INFLUX_ORG: "iiot-poc"
      MONGO_URL: "mongodb://mongodb:27017"
      MONGO_DB: "iiot-alerts"
    restart: unless-stopped

  api-dapr:
    image: daprio/daprd:1.16.9
    container_name: iiot-api-dapr
    command:
      [
        "./daprd",
        "--app-id", "api",
        "--app-port", "3002",
        "--dapr-http-port", "3500",
        "--resources-path", "/components",
      ]
    volumes:
      - ./dapr/components:/components
    network_mode: "service:api"
    depends_on:
      - api
```

## Test / Verification

### Start the API

```bash
cd api
npm install
npm start
```

Expected output:

```
API connected to MongoDB (alerts)
API connected to MongoDB (rules)
API started on http://localhost:3002
  REST: http://localhost:3002/api
  WS:   ws://localhost:3002/ws
  Dapr pub/sub: sensor-data + alerts topics
```

### Test REST endpoints

```bash
# Health check
curl http://localhost:3002/api/health

# Latest values
curl http://localhost:3002/api/sensors/latest | jq

# Temperature history (last hour)
curl "http://localhost:3002/api/sensors/history?type=temperature&range=1h" | jq

# Recent alerts
curl http://localhost:3002/api/alerts | jq

# Unacknowledged critical alerts
curl "http://localhost:3002/api/alerts?severity=critical&acknowledged=false" | jq

# Acknowledge an alert (replace ALERT_ID with a real ObjectId)
curl -X PATCH http://localhost:3002/api/alerts/ALERT_ID/ack
```

### Test Rules CRUD

```bash
# List all rules
curl http://localhost:3002/api/rules | jq

# Create a new rule
curl -X POST http://localhost:3002/api/rules \
  -H "Content-Type: application/json" \
  -d '{
    "ruleId": "rule-temp-high",
    "name": "High Temperature Alert",
    "sensorType": "temperature",
    "condition": { "operator": "gt", "value": 85 },
    "severity": "critical",
    "message": "Temperature exceeds {threshold} {unit}",
    "enabled": true
  }' | jq

# Update a rule (replace RULE_ID)
curl -X PUT http://localhost:3002/api/rules/RULE_ID \
  -H "Content-Type: application/json" \
  -d '{ "condition": { "operator": "gt", "value": 90 } }' | jq

# Delete a rule (replace RULE_ID)
curl -X DELETE http://localhost:3002/api/rules/RULE_ID | jq
```

### Test the WebSocket

Use `wscat` (or a similar tool):

```bash
npx wscat -c ws://localhost:3002/ws
```

> `sensor:data` and `sensor:alert` messages should arrive in real-time while the simulator and rule engine are running.

Example received message:

```json
{
  "event": "sensor:data",
  "data": {
    "sensorId": "factory-1-temperature-01",
    "type": "temperature",
    "value": 45.23,
    "unit": "°C",
    "timestamp": "2026-02-25T20:30:00.000Z"
  }
}
```
