# Feature 06 — Real-Time React Dashboard

## Objective

Create a React dashboard displaying in real-time:
1. **Gauges**: latest value of each sensor (temperature, pressure, vibration)
2. **Charts**: value history over the last few minutes
3. **Alerts**: list of recent alerts with acknowledgment capability
4. **Connection indicator**: WebSocket status (connected/disconnected)

The dashboard updates in real-time via WebSocket, with no page refresh required.

## Prerequisites

- **Feature 05** completed (REST API + WebSocket operational)
- Node.js 20+ installed


## Dashboard Component Tree

```mermaid
graph TD
    APP["App"]
    HOOK["useSensorData hook"]
    RULES_HOOK["useRules hook"]
    WS["useWebSocket hook"]
    CONN["ConnectionStatus"]
    GAUGES["SensorGauge x3"]
    CHARTS["SensorChart x3"]
    ALERTS["AlertList"]
    RULES["RulesManager"]

    APP --> HOOK
    APP --> RULES_HOOK
    HOOK --> WS
    APP --> CONN
    APP --> GAUGES
    APP --> CHARTS
    APP --> ALERTS
    APP --> RULES

    WS <-->|"ws://host/ws"| SERVER["API WebSocket"]
    ALERTS -->|"PATCH /api/alerts/:id/ack"| REST["API REST"]
    RULES -->|"GET/POST/PUT/DELETE /api/rules"| REST
```

### Data Flow

```mermaid
sequenceDiagram
    participant WS as WebSocket
    participant Hook as useSensorData
    participant Gauge as SensorGauge
    participant Chart as SensorChart
    participant Alert as AlertList

    WS->>Hook: sensor:data event
    Hook->>Gauge: update latestValues
    Hook->>Chart: append to history[]

    WS->>Hook: sensor:alert event
    Hook->>Alert: prepend to alerts[]

    Alert->>Hook: acknowledgeAlert(id)
    Hook->>Alert: mark as acknowledged
```


## Test / Verification


→ Open http://localhost:5173



Then open the dashboard. Verify:

1. **Gauges**: values update every 2 seconds
2. **Charts**: curves build up progressively with dynamic threshold reference lines
3. **Alerts**: anomalies appear in the list in real-time (from the Rule Engine)
4. **Connection**: indicator shows "Connected (real-time)"
5. **Acknowledgment**: clicking "Acknowledge" grays out the alert
6. **Rules Manager**: rules are listed, threshold values can be edited inline, rules can be enabled/disabled and deleted

### Verify WebSocket reconnection

1. Stop the API (`Ctrl+C` in the API terminal)
2. Indicator changes to "Disconnected (reconnecting...)"
3. Restart the API
4. Indicator switches back to "Connected" automatically after ~3s
