# Feature 01 — Docker Infrastructure

## Objective

Set up the entire POC infrastructure via Docker Compose:
- **Mosquitto**: MQTT broker for sensor data collection
- **Kafka** (KRaft mode): event bus for decoupling
- **InfluxDB**: time-series storage
- **MongoDB**: alert and rule storage
- **Dapr sidecars**: abstraction layer for pub/sub and MQTT input binding

By the end of this feature, `docker compose up -d` starts all core services with Dapr sidecars and they are accessible from the host machine.

## Prerequisites

- Docker and Docker Compose installed
- Free ports: 1883, 9092, 8086, 27017



## Service Architecture

```mermaid
graph TB
    subgraph Docker Compose
        MQTT["Mosquitto<br/>:1883"]
        KAFKA["Kafka (KRaft)<br/>:9092"]
        INFLUX["InfluxDB<br/>:8086"]
        MONGO["MongoDB<br/>:27017"]
    end

    subgraph Dapr Sidecars
        DS1["bridge-dapr"]
        DS2["consumer-dapr"]
        DS3["rule-engine-dapr"]
        DS4["api-dapr"]
    end

    HOST["Host Machine"] -->|1883| MQTT
    HOST -->|9092| KAFKA
    HOST -->|8086| INFLUX
    HOST -->|27017| MONGO

    DS1 & DS2 & DS3 & DS4 -->|pub/sub| KAFKA
    DS1 -->|input binding| MQTT

    MQTT --- V1["mosquitto-data<br/>mosquitto-log"]
    INFLUX --- V2["influxdb-data"]
    MONGO --- V3["mongodb-data"]
```

## Step-by-Step Tutorial

### Step 1 — Mosquitto Configuration

Create the MQTT broker configuration file.

**File `mosquitto/mosquitto.conf`**:

```conf
# Mosquitto Configuration
listener 1883
allow_anonymous true
persistence true
persistence_location /mosquitto/data/
log_dest stdout
log_type all
```

> `allow_anonymous true` is acceptable for a local POC. In production, configure authentication.

### Step 2 — Dapr Components

Dapr components define how services interact with infrastructure. All services reference these shared component definitions via their sidecars.

**File `dapr/components/pubsub-kafka.yaml`**:

```yaml
apiVersion: dapr.io/v1alpha1
kind: Component
metadata:
  name: sensor-pubsub
spec:
  type: pubsub.kafka
  version: v1
  metadata:
    - name: brokers
      value: "kafka:9092"
    - name: authType
      value: "none"
```

> This component backs the `sensor-pubsub` pub/sub with Kafka. Services publish and subscribe to topics (`sensor-data`, `alerts`) through Dapr HTTP/gRPC calls — no `kafkajs` import needed.

**File `dapr/components/mqtt-binding.yaml`**:

```yaml
apiVersion: dapr.io/v1alpha1
kind: Component
metadata:
  name: mqtt-sensor-binding
scopes:
  - bridge
spec:
  type: bindings.mqtt3
  version: v1
  metadata:
    - name: url
      value: "tcp://mosquitto:1883"
    - name: topic
      value: "sensors/#"
    - name: consumerID
      value: "dapr-mqtt-bridge"
```

> The `scopes` field restricts this binding to the `bridge` service only — other Dapr sidecars will ignore it.

> This input binding subscribes to all MQTT topics under `sensors/#`. When a message arrives, Dapr invokes `POST /mqtt-sensor-binding` on the bridge service.

### Step 3 — Docker Compose

Create the `docker-compose.yml` file at the project root. This includes the 4 infrastructure services. Application services (bridge, consumer, rule-engine, api) will be added in their respective feature files, each with a Dapr sidecar following the pattern below.

> MongoDB is started with `--replSet rs0` to enable Change Streams, used by the Rule Engine (feature 07) to watch for rule changes in real-time.

#### Dapr Sidecar Pattern

Each application service (features 03–07) runs alongside a Dapr sidecar container. Here is the pattern used for every service:

```yaml
  # Application service
  bridge:
    build: ./bridge
    container_name: iiot-bridge
    depends_on:
      mosquitto:
        condition: service_started
      kafka:
        condition: service_healthy
    environment:
      APP_PORT: "3000"
    restart: unless-stopped

  # Dapr sidecar for the bridge
  bridge-dapr:
    image: daprio/daprd:1.16.9
    container_name: iiot-bridge-dapr
    command:
      [
        "./daprd",
        "--app-id", "bridge",
        "--app-port", "3000",
        "--dapr-http-port", "3500",
        "--resources-path", "/components",
      ]
    volumes:
      - ./dapr/components:/components
    network_mode: "service:bridge"
    depends_on:
      - bridge
```

> `network_mode: "service:bridge"` shares the network namespace so the sidecar is reachable at `localhost:3500` from the app. Each service follows this exact pattern — only `app-id`, `app-port`, and `depends_on` differ.

### Step 4 — Create Kafka Topics

Topic creation and MongoDB replica set initialization are automated by one-shot init containers in `docker-compose.yaml`. They run on `docker compose up` and exit after completion.

**`kafka-init`** waits for Kafka to be healthy, then creates both topics:

```yaml
  kafka-init:
    image: apache/kafka:3.7.0
    depends_on:
      kafka:
        condition: service_healthy
    entrypoint: /bin/bash
    command: |
      -c '
      for topic in sensor-data alerts; do
        /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 \
          --create --if-not-exists --topic $$topic \
          --partitions 1 --replication-factor 1
      done
      '
    restart: "no"
```

**`mongo-init`** initializes the replica set:

```yaml
  mongo-init:
    image: mongo:7
    depends_on:
      mongodb:
        condition: service_started
    entrypoint: mongosh
    command: >
      --host mongodb --eval '
      try { rs.status() } catch(e) { rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "mongodb:27017" }] }) }
      '
    restart: "no"
```

To verify manually after startup:

```bash
# List Kafka topics
docker exec iiot-kafka /opt/kafka/bin/kafka-topics.sh \
  --list --bootstrap-server localhost:9092

# Check MongoDB replica set
docker exec iiot-mongodb mongosh --eval "rs.status().ok"
```

## Test / Verification

### Verify all containers are running

```bash
docker compose ps
```

Expected result: 4 infrastructure containers in `running` state.

### Test Mosquitto

```bash
# Terminal 1: subscribe
docker exec iiot-mosquitto mosquitto_sub -t "test/topic" &

# Terminal 2: publish
docker exec iiot-mosquitto mosquitto_pub -t "test/topic" -m "Hello MQTT"
```

> The message `Hello MQTT` should appear in terminal 1.

### Test Kafka

```bash
# List topics
docker exec iiot-kafka /opt/kafka/bin/kafka-topics.sh \
  --list \
  --bootstrap-server localhost:9092
```

> Both `sensor-data` and `alerts` topics should appear.

### Test InfluxDB

Open http://localhost:8086 in a browser.
- Login: `admin` / `adminpassword`
- The `iiot-poc` organization and `sensors` bucket should exist.

### Test MongoDB

```bash
docker exec iiot-mongodb mongosh --eval "db.runCommand({ ping: 1 })"
```

> Result: `{ ok: 1 }`.

### Verify Dapr Components

Once a Dapr sidecar is running (added in later features), verify it loaded the components:

```bash
curl http://localhost:3500/v1.0/healthz
```

> Result: `{}` (HTTP 204 or 200) — confirms the Dapr sidecar is healthy.
