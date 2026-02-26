# Feature 03 — Dapr MQTT-to-Kafka Bridge

## Objective

Create a thin Node.js service that:
1. **Receives** MQTT messages via the Dapr input binding (`POST /mqtt-sensor-binding`)
2. **Publishes** them to the Dapr pub/sub component (`sensor-pubsub` / `sensor-data` topic)

This bridge replaces a traditional MQTT + Kafka client with a ~20-line Express app. Dapr handles all protocol-level concerns — the service only needs HTTP.

## Prerequisites

- **Feature 01** completed (Mosquitto + Kafka + Dapr components operational)
- **Feature 02** completed (simulator available for testing the flow)

## File Structure

```
bridge/
├── package.json
└── index.js
```

## Bridge Architecture

```mermaid
graph LR
    MQTT["Mosquitto<br/>sensors/#"]
    DAPR_BIND["Dapr MQTT<br/>Input Binding"]
    BRIDGE["Bridge Service<br/>(Express)"]
    DAPR_PUB["Dapr Sidecar<br/>pub/sub"]
    KAFKA["Kafka<br/>sensor-data topic"]

    MQTT -->|message| DAPR_BIND
    DAPR_BIND -->|"POST /mqtt-sensor-binding"| BRIDGE
    BRIDGE -->|"POST /v1.0/publish/<br/>sensor-pubsub/sensor-data"| DAPR_PUB
    DAPR_PUB -->|produce| KAFKA
```

> No `mqtt` or `kafkajs` imports — the bridge only uses `express` and makes HTTP calls to the Dapr sidecar at `localhost:3500`.


### How the bridge works

1. The Dapr MQTT input binding (`mqtt-sensor-binding`, configured in Feature 01) subscribes to `sensors/#` on Mosquitto
2. When a message arrives, Dapr calls `POST /mqtt-sensor-binding` on the bridge service
3. The bridge publishes the payload to the Dapr pub/sub component (`sensor-pubsub`) on the `sensor-data` topic
4. Dapr's pub/sub component produces the message to Kafka

The bridge has **zero direct dependencies** on MQTT or Kafka client libraries.

## Test / Verification

### Start the bridge

```bash
cd bridge
npm install
npm start
```

Expected output:

```
Bridge listening on port 3000
  Dapr sidecar: http://localhost:3500
  Pub/sub: sensor-pubsub → topic: sensor-data
--- Waiting for MQTT messages via Dapr binding ---
```

### Start the simulator (other terminal)

```bash
cd simulator
npm start
```

> The bridge should display relayed messages:

```
-> temperature relayed to sensor-data
-> pressure relayed to sensor-data
-> vibration relayed to sensor-data
```

### Verify in Kafka

Consume messages directly from Kafka:

```bash
docker exec iiot-kafka /opt/kafka/bin/kafka-console-consumer.sh \
  --topic sensor-data \
  --bootstrap-server localhost:9092 \
  --from-beginning \
  --max-messages 5
```

> The last 5 JSON messages should be displayed.

### Test without Dapr (local development)

For local testing without the Dapr sidecar, you can simulate the binding callback:

```bash
curl -X POST http://localhost:3000/mqtt-sensor-binding \
  -H "Content-Type: application/json" \
  -d '{"sensorId":"factory-1-temperature-01","type":"temperature","value":72.5,"unit":"°C","timestamp":"2026-02-25T20:30:00.000Z"}'
```
