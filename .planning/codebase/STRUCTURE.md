# Codebase Structure

**Analysis Date:** 2026-03-04

## Directory Layout

```
iiot-poc-dapr/
├── opcua-server/            # OPC UA server: simulates factory machines & sensors
│   ├── src/
│   │   ├── index.js          # Server startup, initialization
│   │   ├── addressSpace.js   # Address space definition, simulation loop
│   │   ├── sensorSimulation.js
│   │   └── mqttCommandHandler.js
│   ├── Dockerfile
│   ├── machines.json         # Machine configuration (shared)
│   └── package.json
├── opcua-gateway/            # OPC UA client: discovers sensors, publishes to Dapr
│   ├── src/
│   │   ├── index.js          # Gateway startup, subscription, Dapr publisher
│   │   └── discovery.js      # Address space browser, node discovery
│   ├── Dockerfile
│   └── package.json
├── consumer/                 # Dapr subscriber: sensor data → InfluxDB
│   ├── index.js              # Consumer startup, InfluxDB writer
│   ├── Dockerfile
│   ├── package.json
│   └── machines.json         # (copy for tag registry building)
├── rule-engine/              # Dapr subscriber: sensor data → rule evaluation → alerts
│   ├── src/
│   │   ├── index.js          # Rule engine startup, subscriber handler
│   │   ├── ruleLoader.js     # MongoDB rule loader
│   │   ├── evaluator.js      # Rule evaluation logic
│   │   └── seed.js           # Database initialization (one-time)
│   ├── Dockerfile
│   └── package.json
├── api/                      # REST API + WebSocket: queries, alerts, rules, tags
│   ├── src/
│   │   ├── index.js          # Express startup, route mounting, WebSocket setup
│   │   ├── mqttClient.js     # (unused in current pipeline)
│   │   ├── routes/
│   │   │   ├── sensors.js    # GET /api/sensors/latest, /history
│   │   │   ├── alerts.js     # GET /api/alerts, PATCH /:id/ack, /:id/shelve
│   │   │   ├── rules.js      # GET/POST/PATCH /api/rules
│   │   │   ├── tags.js       # GET /api/tags, /tags/:nodeId (SCADA registry)
│   │   │   └── machines.js   # GET /api/machines, /clusters (metadata)
│   │   └── ws/
│   │       └── handler.js    # WebSocket setup, broadcast function
│   ├── Dockerfile
│   ├── machines.json         # (copy for tag registry)
│   └── package.json
├── dashboard/                # React SPA: visualization & control
│   ├── src/
│   │   ├── main.jsx          # Vite entry point
│   │   ├── App.jsx           # Main component, tab routing
│   │   ├── App.css           # Global styles
│   │   ├── components/       # React components (JSX)
│   │   │   ├── MachineMonitor.jsx
│   │   │   ├── MachineDetail.jsx
│   │   │   ├── MachineTable.jsx
│   │   │   ├── SensorChart.jsx
│   │   │   ├── SensorGauge.jsx
│   │   │   ├── ProcessView.jsx
│   │   │   ├── TagBrowser.jsx
│   │   │   ├── AlarmManager.jsx
│   │   │   ├── AlertList.jsx
│   │   │   ├── RulesManager.jsx
│   │   │   └── ConnectionStatus.jsx
│   │   └── hooks/            # React hooks (data fetching)
│   │       ├── useWebSocket.js
│   │       ├── useSensorData.js
│   │       ├── useMachines.js
│   │       ├── useRules.js
│   │       └── useTags.js
│   ├── public/               # Static assets
│   ├── dist/                 # Build output (generated)
│   ├── Dockerfile            # nginx serving dist/
│   ├── vite.config.js        # Vite build config
│   ├── eslint.config.js
│   └── package.json
├── dapr/                     # Dapr runtime configuration
│   └── components/
│       └── pubsub-kafka.yaml # Kafka pub/sub component (sensor-pubsub)
├── docker-compose.yaml       # Full infrastructure orchestration
├── machines.json             # Master machine configuration (mounted to services)
├── CLAUDE.md                 # Project instructions for Claude
├── README.md
└── Makefile                  # (optional) build/run targets
```

## Directory Purposes

**opcua-server:**
- Purpose: Standalone OPC UA server simulating an industrial factory with machines and sensors
- Contains: Server initialization, address space builder, sensor simulation loop, MQTT command listener
- Key files:
  - `src/index.js`: Entry point; creates OPC UA server, builds address space, starts simulation, connects to MQTT
  - `src/addressSpace.js`: Defines hierarchical structure (Factory > Clusters > Machines > Sensors); contains simulation state updates
  - `src/sensorSimulation.js`: Timer-based value generation with anomaly injection
  - `src/mqttCommandHandler.js`: Listens on MQTT for machine start/stop commands
  - `machines.json`: Configuration of 30 machines (3 sensors per machine) organized in clusters

**opcua-gateway:**
- Purpose: OPC UA client that connects to server, discovers sensors, and publishes data to Dapr/Kafka
- Contains: Connection manager, address space discovery, subscription handler, Dapr publisher
- Key files:
  - `src/index.js`: Entry point; manages OPC UA session, creates subscriptions, publishes via Dapr HTTP
  - `src/discovery.js`: Browses OPC UA address space to find all sensor NodeIds (recursive traversal)

**consumer:**
- Purpose: Dapr pub/sub subscriber that writes time-series data to InfluxDB
- Contains: Express app declaring subscription, message handler, InfluxDB client
- Key files:
  - `index.js`: Express app listening for Dapr pub/sub messages, writes InfluxDB points with tags

**rule-engine:**
- Purpose: Dapr pub/sub subscriber that evaluates threshold rules and generates alerts
- Contains: Rule loader, evaluator, MongoDB writer, alert publisher
- Key files:
  - `src/index.js`: Express app declaring subscription, calls evaluator, publishes alerts via Dapr
  - `src/ruleLoader.js`: MongoDB client managing rules and alerts collections
  - `src/evaluator.js`: Pure function evaluating rule conditions (gt, gte, lt, lte, eq)
  - `src/seed.js`: One-time initialization script loading sample rules into MongoDB

**api:**
- Purpose: REST API and WebSocket server for querying sensors, alerts, rules; real-time dashboard feed
- Contains: Express routes, InfluxDB query client, MongoDB alerts client, WebSocket handler, Dapr subscription declarations
- Key files:
  - `src/index.js`: Express startup, route mounting, WebSocket server creation, Dapr subscription declarations
  - `src/routes/sensors.js`: InfluxDB queries (/latest, /history with time range and sensor type filters)
  - `src/routes/alerts.js`: MongoDB alerts collection (GET, PATCH for acknowledge/shelve)
  - `src/routes/rules.js`: MongoDB rules collection (CRUD operations)
  - `src/routes/tags.js`: Builds SCADA tag registry from machines.json at request time
  - `src/routes/machines.js`: Returns machine and cluster metadata from machines.json
  - `src/ws/handler.js`: WebSocket setup, broadcasts Dapr pub/sub events to connected clients

**dashboard:**
- Purpose: React single-page application for visualization and control
- Contains: React components for different views, custom hooks for data fetching, styles
- Key files:
  - `src/App.jsx`: Main component with tab router (Monitor, Process View, Alarms), state management
  - `src/components/`: UI components (MachineMonitor, SensorChart, ProcessView, AlarmManager, TagBrowser, RulesManager)
  - `src/hooks/useWebSocket.js`: WebSocket connection, event listening, message queue
  - `src/hooks/useSensorData.js`: Accumulates real-time sensor values and history, tracks alerts
  - `src/hooks/useMachines.js`: Fetches machine metadata, handles start/stop commands
  - `src/hooks/useRules.js`: Fetches and manages rules from API
  - `src/hooks/useTags.js`: Fetches SCADA tag registry

**dapr:**
- Purpose: Dapr sidecar configuration for pub/sub abstraction
- Contains: Kafka component definition
- Key files:
  - `components/pubsub-kafka.yaml`: Defines `sensor-pubsub` component (Kafka brokers: kafka:9092)

## Key File Locations

**Entry Points:**
- `opcua-server/src/index.js`: OPC UA server startup (async main function, lines 12-61)
- `opcua-gateway/src/index.js`: Gateway startup and subscription handler (startGateway function + express app)
- `consumer/index.js`: Consumer startup and message handler (express app)
- `rule-engine/src/index.js`: Rule engine startup and message handler (start function)
- `api/src/index.js`: API startup, route mounting, WebSocket (start function)
- `dashboard/src/main.jsx`: React Vite entry point

**Configuration:**
- `machines.json`: Root-level machine configuration (mounted to all containers)
- `docker-compose.yaml`: Full infrastructure definition (services, volumes, networks)
- `dapr/components/pubsub-kafka.yaml`: Dapr pub/sub component configuration
- Each service has `Dockerfile` and `package.json` (pnpm 10.28.1)

**Core Logic:**
- `opcua-server/src/addressSpace.js`: OPC UA information model builder and simulation state
- `opcua-gateway/src/discovery.js`: Address space browser (recursive traversal)
- `rule-engine/src/evaluator.js`: Rule condition evaluation (pure function, lines 1-50)
- `api/src/ws/handler.js`: WebSocket broadcast logic (lines 1-34)
- `consumer/index.js`: InfluxDB Point creation with tags (lines 30-44)

**API Routes:**
- `api/src/routes/sensors.js`: Time-series queries (latest, history)
- `api/src/routes/alerts.js`: Alert CRUD and lifecycle (acknowledge, shelve)
- `api/src/routes/rules.js`: Rule management (GET, POST, PATCH, DELETE)
- `api/src/routes/tags.js`: SCADA tag registry builder (GET /, GET /:nodeId)
- `api/src/routes/machines.js`: Machine/cluster metadata (GET /api/machines, /clusters)

**Testing:**
- No test files currently; `npm test` in all services is a placeholder script

## Naming Conventions

**Files:**

- Service directories: `kebab-case` (opcua-server, opcua-gateway, rule-engine)
- JS modules: `camelCase.js` (index.js, addressSpace.js, sensorSimulation.js, mqttCommandHandler.js, discovery.js, evaluator.js, ruleLoader.js)
- React components: `PascalCase.jsx` (App.jsx, MachineMonitor.jsx, SensorChart.jsx, ProcessView.jsx)
- Configuration: lowercase with extensions (package.json, Dockerfile, docker-compose.yaml, machines.json)
- OPC UA NodeIds: String format `ns=1;s=machine-001.temperature` (namespace 1, string identifier)

**Directories:**

- Source code: `src/` (Python would use this; JS services also follow)
- Routes: `src/routes/` (API route handlers)
- Components: `src/components/` (React UI)
- Hooks: `src/hooks/` (React hooks)
- WebSocket: `src/ws/` (WebSocket handler)
- Infrastructure: `dapr/components/` (Dapr configuration)
- Build output: `dist/` (React Vite build)

## Where to Add New Code

**New Feature (e.g., new sensor type):**
- Update `machines.json` to add sensor type to machine configs
- OPC UA server: No change needed (simulates all types in addressSpace.js)
- OPC UA gateway: No change needed (discovers dynamically)
- Consumer: Automatically ingests new type via unchanged handler
- Rule engine: Add rule documents to MongoDB with new sensor type
- API tags.js: Update `ALARM_LIMITS` object (line 9-13) with new sensor type limits
- Dashboard: Update sensor type in chart/gauge components as needed

**New API Endpoint:**
- Create file: `api/src/routes/newFeature.js` with Express Router
- Export: `module.exports = router`
- Import in `api/src/index.js`: `const newRouter = require("./routes/newFeature")`
- Mount: `app.use("/api/newFeature", newRouter)` in start() function (around line 26-31)

**New Service (e.g., data enrichment service):**
- Create directory: `/newservice/`
- Create: `newservice/src/index.js` with Express app
- Create: `newservice/package.json` with service metadata
- Create: `newservice/Dockerfile` based on existing patterns
- Add docker-compose.yaml:
  - Service entry for newservice
  - Dapr sidecar if using pub/sub (see consumer-dapr pattern)
  - Dependencies on kafka, influxdb, mongodb as needed
- Declare subscriptions in `/dapr/subscribe` endpoint if consuming Dapr topics

**New React Component:**
- Create: `dashboard/src/components/NewComponent.jsx` with export default function
- Hook dependencies: Wrap with existing hooks (useSensorData, useMachines, useWebSocket, etc.)
- Import in `dashboard/src/App.jsx`: `import { NewComponent } from "./components/NewComponent"`
- Render: Add to appropriate tab section in App.jsx (around lines 62-108)

**Utilities & Shared Code:**
- Shared helpers: Not used; each service has own dependencies (no monorepo shared lib)
- To share code: Create common npm package or copy utils file to each service

## Special Directories

**node_modules/:**
- Purpose: NPM dependencies
- Generated: Yes (pnpm install)
- Committed: No (in .gitignore)
- Management: pnpm 10.28.1 (each service has independent pnpm-lock.yaml)

**dist/ (dashboard only):**
- Purpose: Vite build output (minified React app)
- Generated: Yes (`npm run build` or Docker build stage)
- Committed: No (in .gitignore)
- Deployment: Served by nginx in dashboard container on port 80

**.planning/codebase/:**
- Purpose: GSD (Get-Shit-Done) codebase analysis documents
- Files: ARCHITECTURE.md, STRUCTURE.md, CONVENTIONS.md, TESTING.md, STACK.md, INTEGRATIONS.md, CONCERNS.md
- Committed: Yes (guides future development phases)

**dapr/components/:**
- Purpose: Dapr runtime component definitions
- Files: YAML manifests (pubsub-kafka.yaml)
- Usage: Mounted to dapr sidecars via docker-compose volumes
- Committed: Yes

---

*Structure analysis: 2026-03-04*
