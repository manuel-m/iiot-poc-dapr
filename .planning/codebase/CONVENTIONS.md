# Coding Conventions

**Analysis Date:** 2026-03-04

## Naming Patterns

**Files:**
- Lowercase with hyphens for directories: `opcua-gateway/`, `rule-engine/`
- camelCase for JavaScript/React files: `sensorSimulation.js`, `useMachines.js`
- snake_case for configuration data keys: `rule_id`, `sensor_type`, `factory_id`

**Functions:**
- camelCase for all functions: `startMachineSimulation()`, `buildAddressSpace()`, `publishToDapr()`
- Descriptive action verbs: `fetch*`, `build*`, `start*`, `stop*`, `load*`
- React hooks use camelCase: `useMachines()`, `useWebSocket()`, `useSensorData()`

**Variables:**
- camelCase for all variables and constants: `PUBLISHING_INTERVAL`, `liveValues`, `machineIds`
- Uppercase for module-level constants: `SENSOR_UNITS`, `ALARM_LIMITS`, `OPERATORS`
- Descriptive names for objects and collections: `machineConfigs`, `alertsCollection`, `sensorData`

**Types/Objects:**
- PascalCase for classes: `RuleLoader`, `InfluxDB`, `OPCUAClient`
- camelCase for object properties: `machineId`, `sensorType`, `qualityCode`
- Plural names for collections/arrays: `machines`, `clusters`, `rules`, `sensors`

## Code Style

**Formatting:**
- ESLint configured for dashboard (see `dashboard/eslint.config.js`)
- Line length: No enforced limit observed, varies 80-100 characters
- Indentation: 2 spaces throughout (Express, Node.js, React)
- Semicolons: Required at end of statements

**Linting:**
- ESLint v9.39.1 for React/JS code
- Config: `dashboard/eslint.config.js`
- Rules: `no-unused-vars` with pattern exception for uppercase variables
- No linting configured for backend Node.js services yet
- Dashboard linting checks React hooks and refresh rules

## Import Organization

**Order:**
1. Node.js built-in modules (`express`, `http`, `fs`)
2. Third-party dependencies (`@influxdata/influxdb-client`, `mongodb`, `mqtt`, `node-opcua-client`)
3. Local modules (relative paths `./routes`, `./discovery`)
4. React imports first, then hooks (`import React`, `useState`, `useEffect`)

**Path Aliases:**
- None configured; all imports use relative paths or full module names
- Absolute imports from src root not used

**Examples:**
```javascript
// api/src/index.js (CommonJS)
const express = require("express");
const cors = require("cors");
const sensorsRouter = require("./routes/sensors");

// dashboard/src/hooks/useMachines.js (ES6)
import { useState, useEffect, useCallback } from "react";
```

## Error Handling

**Patterns:**
- Try-catch blocks in async functions for error isolation
- Error logging with `console.error("Context:", err.message)` format
- HTTP routes return `500 { error: "Description" }` on caught errors
- No custom error classes; Error messages logged to console
- Process-level error handling: `process.exit(1)` after fatal errors

**Examples:**
```javascript
// Typical error handling in routes
router.get("/", async (req, res) => {
  try {
    const data = await collection.find(filter).toArray();
    res.json({ data });
  } catch (err) {
    console.error("Error /endpoint:", err.message);
    res.status(500).json({ error: "Operation failed" });
  }
});

// Graceful shutdown pattern
process.on("SIGINT", async () => {
  console.log("\nStopping service...");
  await client.close();
  process.exit(0);
});
```

## Logging

**Framework:** Node.js built-in `console` (no logging library)

**Patterns:**
- `console.log()` for startup messages and stats
- `console.error()` for errors with context prefix: `"Error /route:", err.message`
- `console.warn()` for non-critical issues: `"Unknown operator: {name}"`
- Periodic stats logging every 10-50 messages: `if (stats.processed % 30 === 0)`
- Connection/state changes logged: `"Connected to..."`, `"Monitoring N sensors"`
- No structured logging; plain text format

**Examples:**
```javascript
console.log(`Consumer listening on port ${APP_PORT}`);
console.error("Message processing error:", err.message);
console.warn(`Unknown operator: ${operator} (rule: ${rule.ruleId})`);
if (stats.processed % 10 === 0) {
  console.log(`Stats: ${stats.processed} processed, ${stats.influxWrites} writes`);
}
```

## Comments

**When to Comment:**
- Block comments for top-level sections: `// --- Configuration ---`, `// --- OPC UA client ---`
- Inline comments only for non-obvious logic
- JSDoc comments for exported functions and classes (minimal use)

**JSDoc/TSDoc:**
- Minimal JSDoc usage observed
- Example from `discovery.js`:
```javascript
/**
 * Browse the OPC UA address space from the IIoTFactory folder
 * to discover all sensor variable NodeIds.
 *
 * Returns an array of: { nodeId, browseName, clusterId, machineId, sensorType }
 */
async function discoverSensorNodes(session) { ... }
```

## Function Design

**Size:**
- Most functions 10-50 lines
- Longer functions break responsibility: `buildAddressSpace()` ~70 lines (initialization)
- Small utility functions: 3-10 lines (e.g., `mapQualityCode()`)

**Parameters:**
- Prefer explicit parameters over context objects
- Constructor injection for dependencies (e.g., `RuleLoader` takes `mongoUrl, dbName`)
- No default parameters except environment variables with fallbacks

**Return Values:**
- Functions return data directly or promise-wrapped
- Dapr handlers return `{ status: "SUCCESS" }` JSON responses
- Constructors return class instances; factories return exports via `module.exports`

## Module Design

**Exports:**
- CommonJS `module.exports` for Node.js services
- Named exports for utility functions: `{ discoverSensorNodes }`, `{ evaluate }`
- Classes exported as named: `{ RuleLoader }`
- React hooks exported as named ES6: `export function useMachines() { ... }`

**Barrel Files:**
- None used; imports directly reference specific files
- Each service has single entry point: `src/index.js`

**Examples:**
```javascript
// CommonJS export pattern (Node.js)
module.exports = { evaluate };
module.exports = { RuleLoader };
module.exports = { router, initMongo };

// ES6 export pattern (React)
export function useMachines() { ... }

// Mixed imports
const { discoverSensorNodes } = require("./discovery");
const express = require("express");
```

## Async/Await

**Pattern:**
- Async functions for I/O operations (DB, network, file)
- Await for database operations and HTTP calls
- Promise-based callbacks for event handlers (subscriptions, WebSocket)
- No explicit Promise wrapping; use async/await syntax

**Example:**
```javascript
async function startGateway() {
  // Retry with backoff
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await client.connect(OPCUA_ENDPOINT);
      break;
    } catch (err) {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  // Create session and resources
  const session = await client.createSession();
  const subscription = await session.createSubscription2({ ... });
}
```

## Configuration

**Environment Variables:**
- All external config via process.env with defaults
- Format: `UPPERCASE_WITH_UNDERSCORES`
- Examples: `APP_PORT`, `MONGO_URL`, `DAPR_HTTP_PORT`, `INFLUX_TOKEN`
- Defaults inline in code: `process.env.PORT || 3002`

**Configuration Objects:**
- Centralized at module top: `const config = { influx: { url, token, org, bucket } }`
- No separate config files (all env-based)

---

*Convention analysis: 2026-03-04*
