# Feature 02 — IoT Sensor Simulator

## Objective

Create a Node.js script that simulates industrial sensors and publishes their data to the Mosquitto MQTT broker. Simulated sensors:

| Sensor       | MQTT Topic                      | Unit    | Normal Range   |
|-------------|----------------------------------|---------|----------------|
| Temperature | `sensors/factory-1/temperature`  | °C      | 20 – 80        |
| Pressure    | `sensors/factory-1/pressure`     | bar     | 1.0 – 10.0     |
| Vibration   | `sensors/factory-1/vibration`    | mm/s    | 0.5 – 5.0      |

The simulator sends one message per sensor every **2 seconds** and occasionally introduces abnormal values to trigger downstream alerts.

## Prerequisites

- **Feature 01** completed (Mosquitto accessible on `localhost:1883`)
- Node.js 20+ installed


## Message Flow

```mermaid
graph LR
    SIM["Simulator<br/>(mqtt npm)"] -->|"sensors/factory-1/temperature"| MQTT["Mosquitto :1883"]
    SIM -->|"sensors/factory-1/pressure"| MQTT
    SIM -->|"sensors/factory-1/vibration"| MQTT

    subgraph Dapr Boundary
        DAPR_BIND["Dapr MQTT<br/>Input Binding"]
        KAFKA["Kafka<br/>sensor-data topic"]
    end

    MQTT -->|"sensors/#"| DAPR_BIND
    DAPR_BIND -->|"POST /mqtt-sensor-binding<br/>(bridge service)"| KAFKA

    style SIM fill:#4ade80,color:#000
    style MQTT fill:#60a5fa,color:#000
    style DAPR_BIND fill:#a78bfa,color:#000
```

> The simulator publishes directly to Mosquitto using the `mqtt` npm package — it simulates a real IoT device that knows nothing about Dapr. Messages are picked up by the Dapr MQTT input binding configured in Feature 01 and relayed to Kafka via the bridge service (Feature 03).

## Step-by-Step Tutorial

### Step 1 — Initialize the project

```bash
mkdir -p simulator
cd simulator
npm init -y
npm install mqtt
```

### Step 2 — Package file

**File `simulator/package.json`**:

```json
{
  "name": "iiot-sensor-simulator",
  "version": "1.0.0",
  "description": "IIoT industrial sensor simulator",
  "main": "index.js",
  "scripts": {
    "start": "node index.js"
  },
  "dependencies": {
    "mqtt": "^5.0.0"
  }
}
```

### Step 3 — Simulator script

**File `simulator/index.js`**:

```javascript
const mqtt = require("mqtt");

// --- Configuration ---
const MQTT_BROKER = process.env.MQTT_BROKER || "mqtt://localhost:1883";
const FACTORY_ID = process.env.FACTORY_ID || "factory-1";
const INTERVAL_MS = parseInt(process.env.INTERVAL_MS, 10) || 2000;
const ANOMALY_PROBABILITY = 0.1; // 10% chance of abnormal value

// --- Sensor definitions ---
const sensors = [
  {
    type: "temperature",
    unit: "°C",
    min: 20,
    max: 80,
    anomalyMin: 90,
    anomalyMax: 120,
  },
  {
    type: "pressure",
    unit: "bar",
    min: 1.0,
    max: 10.0,
    anomalyMin: 12.0,
    anomalyMax: 20.0,
  },
  {
    type: "vibration",
    unit: "mm/s",
    min: 0.5,
    max: 5.0,
    anomalyMin: 7.0,
    anomalyMax: 15.0,
  },
];

// --- Utility functions ---
function randomInRange(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 100) / 100;
}

function generateReading(sensor) {
  const isAnomaly = Math.random() < ANOMALY_PROBABILITY;
  const value = isAnomaly
    ? randomInRange(sensor.anomalyMin, sensor.anomalyMax)
    : randomInRange(sensor.min, sensor.max);

  return {
    sensorId: `${FACTORY_ID}-${sensor.type}-01`,
    factoryId: FACTORY_ID,
    type: sensor.type,
    value,
    unit: sensor.unit,
    timestamp: new Date().toISOString(),
    isAnomaly,
  };
}

// --- MQTT connection ---
const client = mqtt.connect(MQTT_BROKER, {
  clientId: `simulator-${FACTORY_ID}-${Date.now()}`,
  clean: true,
});

client.on("connect", () => {
  console.log(`Connected to MQTT broker: ${MQTT_BROKER}`);
  console.log(`  Factory: ${FACTORY_ID}`);
  console.log(`  Interval: ${INTERVAL_MS}ms`);
  console.log(`  Anomaly probability: ${ANOMALY_PROBABILITY * 100}%`);
  console.log("---");

  // Publish data at regular intervals
  setInterval(() => {
    sensors.forEach((sensor) => {
      const reading = generateReading(sensor);
      const topic = `sensors/${FACTORY_ID}/${sensor.type}`;

      client.publish(topic, JSON.stringify(reading), { qos: 1 }, (err) => {
        if (err) {
          console.error(`Publish error ${topic}:`, err.message);
        } else {
          const flag = reading.isAnomaly ? " !! ANOMALY" : "";
          console.log(
            `-> ${topic} : ${reading.value} ${reading.unit}${flag}`
          );
        }
      });
    });
  }, INTERVAL_MS);
});

client.on("error", (err) => {
  console.error("MQTT error:", err.message);
});

client.on("offline", () => {
  console.warn("Disconnected from MQTT broker. Reconnecting...");
});

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\nStopping simulator...");
  client.end(false, () => process.exit(0));
});
```

### Step 4 — Message format

Each published message has this JSON structure:

```json
{
  "sensorId": "factory-1-temperature-01",
  "factoryId": "factory-1",
  "type": "temperature",
  "value": 72.45,
  "unit": "°C",
  "timestamp": "2026-02-25T20:30:00.000Z",
  "isAnomaly": false
}
```

## Test / Verification

### Start the simulator

```bash
cd simulator
npm install
npm start
```

Expected output:

```
Connected to MQTT broker: mqtt://localhost:1883
  Factory: factory-1
  Interval: 2000ms
  Anomaly probability: 10%
---
-> sensors/factory-1/temperature : 45.23 °C
-> sensors/factory-1/pressure : 6.78 bar
-> sensors/factory-1/vibration : 2.34 mm/s
-> sensors/factory-1/temperature : 95.12 °C !! ANOMALY
...
```

### Verify with mosquitto_sub

In another terminal:

```bash
docker exec iiot-mosquitto mosquitto_sub -t "sensors/#" -v
```

→ Simulator messages should appear in real-time with the topic and JSON payload.

### Verify anomalies

Let it run for 1-2 minutes. About 10% of messages should be marked `!! ANOMALY`.
