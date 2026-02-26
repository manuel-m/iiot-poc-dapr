# Feature 04 — Kafka Consumer → InfluxDB (via Dapr)

## Objective

Create a Node.js service that:
1. **Subscribes** to the `sensor-data` topic via Dapr pub/sub
2. **Writes metrics** to InfluxDB (time-series)

That's it. Alert detection is handled by the dedicated Rule Engine (Feature 07).

## Prerequisites

- **Feature 01** completed (InfluxDB + Kafka + Dapr operational)
- **Features 02-03** completed (active data flow in Kafka)

## File Structure

```
consumer/
├── package.json
└── index.js
```

## Consumer Architecture

```mermaid
graph LR
    KAFKA["Kafka<br/>sensor-data"]
    DAPR["Dapr Sidecar<br/>(pub/sub)"]
    CONSUMER["Consumer<br/>(Express)"]
    INFLUX["InfluxDB<br/>sensors bucket"]

    KAFKA -->|message| DAPR
    DAPR -->|"POST /sensor-data"| CONSUMER
    CONSUMER -->|write point| INFLUX
```

> No `kafkajs` import — the consumer receives messages via Dapr pub/sub HTTP callbacks.



### How the consumer works

1. On startup, the consumer exposes `GET /dapr/subscribe` declaring its interest in the `sensor-data` topic on `sensor-pubsub`
2. The Dapr sidecar calls this endpoint, subscribes to Kafka on behalf of the consumer
3. When a message arrives, Dapr delivers it via `POST /sensor-data`
4. The consumer writes the data point to InfluxDB

The consumer has **no direct Kafka dependency** — Dapr handles all Kafka protocol details.

### Docker Compose service

Add the consumer and its Dapr sidecar to `docker-compose.yml`:


### Verify InfluxDB

Open http://localhost:8086, go to **Data Explorer**:

- Bucket: `sensors`
- Measurement: `sensor_reading`
- Filter by `sensor_type` → `temperature`, `pressure`, `vibration`

> Data should appear as charts.

**Or via CLI**:

```bash
docker exec iiot-influxdb influx query '
  from(bucket: "sensors")
    |> range(start: -5m)
    |> filter(fn: (r) => r._measurement == "sensor_reading")
    |> limit(n: 5)
' --org iiot-poc --token my-super-secret-token
```
