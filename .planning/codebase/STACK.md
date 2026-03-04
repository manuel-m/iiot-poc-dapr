# Technology Stack

**Analysis Date:** 2026-03-04

## Languages

**Primary:**
- JavaScript (Node.js) - All backend services and dashboard tooling
- JSX/React - Dashboard frontend (React 19.2.0)

**Secondary:**
- YAML - Docker Compose, Dapr component definitions

## Runtime

**Environment:**
- Node.js 22 (Alpine-based Docker images: `node:22-alpine`)
- All services containerized via Docker with Docker Compose orchestration

**Package Manager:**
- pnpm 10.28.1 - Used across all backend services and dashboard
- Lockfile: `pnpm-lock.yaml` present in all service directories

## Frameworks

**Backend:**
- Express 5.2.1 - REST API framework used in:
  - `api/src/index.js` - Main API server
  - `opcua-gateway/src/index.js` - OPC UA gateway
  - `consumer/index.js` - Kafka consumer
  - `rule-engine/src/index.js` - Rule engine
  - `bridge/` - MQTT-to-Kafka bridge
- node-opcua 2.133.0 - OPC UA protocol implementation:
  - `node-opcua` - Server (opcua-server)
  - `node-opcua-client` - Client (opcua-gateway)

**Frontend:**
- React 19.2.0 - Dashboard UI framework (`dashboard/src`)
- Vite 7.3.1 - Build tool and dev server for dashboard
- Recharts 3.7.0 - React charting library for dashboards

**Testing/Dev Tools:**
- ESLint 9.39.1 - Linting (dashboard only)
- @eslint/js 9.39.1 - ESLint config
- @vitejs/plugin-react 5.1.1 - React plugin for Vite

## Key Dependencies

**Critical:**
- @influxdata/influxdb-client 1.35.0 - Time-series database client (consumer, api)
- mongodb 7.1.0 - MongoDB driver for alerts and rules (api, rule-engine)
- mqtt 5.10.4 - MQTT client for command pub/sub (opcua-server, api)
- ws 8.19.0 - WebSocket server for real-time data streaming (api)

**Messaging & Orchestration:**
- Dapr sidecar 1.16.9 - Abstraction layer for pub/sub, uses Kafka internally
  - Configured in docker-compose: `daprio/daprd:1.16.9`
  - Components defined in `dapr/components/pubsub-kafka.yaml`

**Utilities:**
- cors 2.8.6 - CORS middleware for API (api)
- express 5.2.1 - Core HTTP framework (all services)

## Configuration

**Environment Variables:**
- `OPCUA_PORT` (4840) - OPC UA server listen port
- `OPCUA_HOSTNAME` (opcua-server) - OPC UA server hostname for gateway discovery
- `OPCUA_ENDPOINT` (opc.tcp://opcua-server:4840/UA/IIoTServer) - Gateway connection endpoint
- `APP_PORT` (3001-3004) - Service ports per deployment:
  - Consumer: 3001
  - API: 3002
  - Rule Engine: 3003
  - OPC UA Gateway: 3004
- `DAPR_HTTP_PORT` (3500) - Dapr sidecar HTTP port
- `INFLUX_URL`, `INFLUX_TOKEN`, `INFLUX_ORG`, `INFLUX_BUCKET` - InfluxDB connection
- `MONGO_URL`, `MONGO_DB` - MongoDB connection
- `MQTT_BROKER_URL` (mqtt://mosquitto:1883) - Mosquitto MQTT broker address
- `PUBLISHING_INTERVAL_MS` (1000) - OPC UA subscription publishing interval
- `SAMPLING_INTERVAL_MS` (1000) - OPC UA subscription sampling interval
- `SIMULATION_INTERVAL_MS` (2000) - Sensor value update interval in OPC UA server

**Build Configuration:**
- `docker-compose.yaml` - Orchestrates all services, databases, and sidecars
- `.Dockerfiles` in each service directory (FROM node:22-alpine)
- `dashboard/Dockerfile` - Multi-stage build: Node build → Nginx static serve
- `dapr/components/pubsub-kafka.yaml` - Kafka pub/sub configuration for Dapr

## Platform Requirements

**Development:**
- Docker 20.10+ with Docker Compose
- Node.js 22 LTS (for local development without Docker)
- pnpm 10.28.1
- OPC UA commander (`npx opcua-commander`) for address space browsing

**Production:**
- Docker runtime with Compose
- Kubernetes-compatible (Dapr sidecars support K8s via Dapr annotation injection)
- All services stateless except data persistence layers (MongoDB, InfluxDB)

## Version Pinning

All services use exact versions for reproducibility:
- Framework packages: ^X.Y.Z (caret allows patch updates)
- Database clients: ^X.Y.Z
- Build tools: ^X.Y.Z
- Node.js: Fixed to 22 (Alpine tag)
- Dapr: Fixed to 1.16.9

Lockfiles (`pnpm-lock.yaml`) in each service ensure exact reproducibility across deployments.

---

*Stack analysis: 2026-03-04*
