# Testing Patterns

**Analysis Date:** 2026-03-04

## Test Framework

**Runner:**
- Not configured
- All package.json scripts have placeholder: `"test": "echo \"Error: no test specified\" && exit 1"`
- No testing framework installed in any service (no Jest, Vitest, Mocha, etc.)

**Assertion Library:**
- Not used; no test infrastructure present

**Run Commands:**
```bash
npm test                   # Returns "Error: no test specified" for all services
```

## Test File Organization

**Location:**
- No test files exist in codebase
- No `.test.js`, `.spec.js`, `__tests__/`, or `test/` directories present

**Naming:**
- Not applicable; convention would follow pattern `*.test.js` or `*.spec.js` based on files

**Structure:**
- No existing test structure to document

## Current Testing Gap

**Critical Missing Test Infrastructure:**
- No unit tests for business logic modules
- No integration tests for API routes
- No tests for Dapr pub/sub handlers
- No tests for rule evaluation engine
- No tests for React components or hooks
- No tests for OPC UA discovery logic

**Untested Core Modules:**
1. `rule-engine/src/evaluator.js` - Rule threshold evaluation logic
2. `rule-engine/src/ruleLoader.js` - MongoDB rule loading and subscriptions
3. `api/src/routes/alerts.js` - Alert CRUD operations
4. `api/src/routes/tags.js` - SCADA tag registry generation
5. `opcua-gateway/src/discovery.js` - OPC UA address space traversal
6. `dashboard/src/hooks/*.js` - React hooks for data fetching and WebSocket

## Recommended Test Strategy

**Testing Framework Setup:**
- **Backend:** Jest or Vitest (works well with Node.js)
- **Frontend:** Vitest (Vite-native) + React Testing Library for components
- **Consider:** MongoDB test fixtures (MongoMemoryServer) for integration tests

**Test Organization Pattern (to adopt):**
```
api/
├── src/
│   └── routes/
│       ├── alerts.js
│       └── alerts.test.js           # co-located with source
├── tests/                            # or shared fixtures
│   └── fixtures/
│       └── mockData.js
└── package.json

rule-engine/
├── src/
│   ├── evaluator.js
│   ├── evaluator.test.js            # next to source
│   └── ruleLoader.js
└── __tests__/                        # or separate directory
    ├── evaluator.spec.js
    └── ruleLoader.spec.js
```

## Suggested Unit Test Examples

**For `rule-engine/src/evaluator.js`:**
```javascript
// evaluator.test.js
const { evaluate } = require("./evaluator");

describe("evaluate", () => {
  it("triggers alert when reading exceeds threshold (gt)", () => {
    const reading = {
      value: 90,
      type: "temperature",
      sensorId: "sensor-001",
      timestamp: new Date(),
    };
    const rules = [
      {
        ruleId: "rule-1",
        condition: { operator: "gt", value: 85 },
        severity: "critical",
        message: "Temperature exceeds {threshold}",
      },
    ];

    const alerts = evaluate(reading, rules);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe("critical");
  });

  it("does not trigger alert when reading is below threshold", () => {
    const reading = { value: 70, type: "temperature" };
    const rules = [
      {
        ruleId: "rule-1",
        condition: { operator: "gt", value: 85 },
      },
    ];

    const alerts = evaluate(reading, rules);
    expect(alerts).toHaveLength(0);
  });

  it("handles unknown operators gracefully", () => {
    const reading = { value: 50, type: "temperature" };
    const rules = [
      {
        ruleId: "rule-1",
        condition: { operator: "unknown", value: 85 },
      },
    ];

    const alerts = evaluate(reading, rules);
    expect(alerts).toHaveLength(0); // No alert triggered
  });
});
```

**For `api/src/routes/alerts.js` (integration test):**
```javascript
// alerts.test.js
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { initMongo } = require("./alerts");

describe("GET /api/alerts", () => {
  let mongoServer;
  let alertsCollection;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGO_URL = mongoServer.getUri();
    const db = await initMongo();
    alertsCollection = db.collection("alerts");
  });

  afterAll(async () => {
    await mongoServer.stop();
  });

  it("returns all alerts sorted by timestamp descending", async () => {
    const alerts = [
      { timestamp: new Date("2026-03-01"), severity: "critical" },
      { timestamp: new Date("2026-03-02"), severity: "warning" },
    ];
    await alertsCollection.insertMany(alerts);

    const response = await request(app).get("/api/alerts");
    expect(response.status).toBe(200);
    expect(response.body.count).toBe(2);
    expect(response.body.data[0].timestamp).toBeGreaterThan(
      response.body.data[1].timestamp
    );
  });
});
```

**For `opcua-gateway/src/discovery.js`:**
```javascript
// discovery.test.js
const { discoverSensorNodes } = require("./discovery");

describe("discoverSensorNodes", () => {
  it("returns empty array when IIoTFactory not found", async () => {
    const mockSession = {
      browse: jest.fn().mockResolvedValue({ references: [] }),
    };

    const nodes = await discoverSensorNodes(mockSession);
    expect(nodes).toEqual([]);
  });

  it("discovers sensor nodes from address space hierarchy", async () => {
    const mockSession = {
      browse: jest
        .fn()
        .mockResolvedValueOnce({
          references: [
            { browseName: { name: "IIoTFactory" }, nodeId: "ns=1;i=1" },
          ],
        })
        .mockResolvedValueOnce({
          references: [{ browseName: { name: "cluster-001" }, nodeId: "ns=1;i=2" }],
        })
        .mockResolvedValueOnce({
          references: [{ browseName: { name: "machine-001" }, nodeId: "ns=1;i=3" }],
        })
        .mockResolvedValueOnce({
          references: [
            {
              browseName: { name: "temperature" },
              nodeId: "ns=1;s=machine-001.temperature",
              nodeClass: 2, // Variable
            },
          ],
        }),
    };

    const nodes = await discoverSensorNodes(mockSession);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].sensorType).toBe("temperature");
  });
});
```

**For React hooks (e.g., `useMachines.js`):**
```javascript
// useMachines.test.js
import { renderHook, waitFor } from "@testing-library/react";
import { useMachines } from "./useMachines";

describe("useMachines", () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  it("fetches machines on mount", async () => {
    global.fetch.mockResolvedValueOnce({
      json: async () => ({ data: [{ machineId: "001" }] }),
    });

    const { result } = renderHook(() => useMachines());

    await waitFor(() => {
      expect(result.current.machines).toHaveLength(1);
    });
  });

  it("startMachine sends POST request", async () => {
    global.fetch.mockResolvedValueOnce({
      json: async () => ({ data: [] }),
    });

    const { result } = renderHook(() => useMachines());

    global.fetch.mockClear();
    global.fetch.mockResolvedValueOnce({ ok: true });

    result.current.startMachine("001");

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith("/api/machines/001/start", {
        method: "POST",
      });
    });
  });
});
```

## Mocking Strategy

**Framework:** Jest (recommended for both Node.js and React)

**What to Mock:**
- External HTTP calls (Dapr, InfluxDB, MongoDB) in unit tests
- File system operations when testing config loading
- Third-party client initialization (OPCUAClient, MongoClient)
- Browser APIs in React tests (WebSocket, fetch, localStorage)

**What NOT to Mock:**
- Business logic functions (evaluators, parsers)
- Synchronous utilities
- In integration tests: actual database (use MongoMemoryServer)
- In integration tests: actual pub/sub connectivity (if testing Dapr handlers)

## Test Data/Fixtures

**Fixture Location (to create):**
- `tests/fixtures/sensorData.js` - Sample sensor readings
- `tests/fixtures/rules.js` - Sample alert rules
- `tests/fixtures/machines.json` - Sample machine configuration

**Example fixture (to adopt):**
```javascript
// tests/fixtures/sensorData.js
module.exports = {
  validReading: {
    sensorId: "sensor-001",
    machineId: "machine-001",
    clusterId: "cluster-001",
    factoryId: "cluster-001",
    type: "temperature",
    value: 75,
    unit: "°C",
    timestamp: new Date("2026-03-04T12:00:00Z").toISOString(),
    isAnomaly: false,
    nodeId: "ns=1;s=machine-001.temperature",
    qualityCode: "Good",
    sourceTimestamp: new Date("2026-03-04T12:00:00Z").toISOString(),
    source: "opcua",
  },
  anomalyReading: {
    // Same as above but isAnomaly: true, value: 95
  },
};
```

## Coverage

**Requirements:**
- Not enforced currently; no coverage configuration exists

**Recommended Targets (to implement):**
- Minimum 70% line coverage for core logic
- 90%+ coverage for rule evaluation, threshold logic
- 60%+ coverage for integration points (API routes, Dapr handlers)
- No coverage requirement for infrastructure (main server startup)

**View Coverage (command to add):**
```bash
# After Jest setup
npm test -- --coverage
npm test -- --coverage --coveragePathIgnorePatterns="/node_modules/"
```

## Test Types (Recommended Structure)

**Unit Tests:**
- Scope: Single function or class method
- Location: `*.test.js` next to source
- Examples: `evaluator.test.js`, `ruleLoader.test.js`
- Mocking: All external dependencies
- Speed: <1s per test

**Integration Tests:**
- Scope: Module + database/API interaction
- Location: `__tests__/integration/` or `*.integration.test.js`
- Examples: Test alert route + MongoDB, rule loader + change stream
- Mocking: None for the primary resource being tested
- Speed: 1-5s per test (DB operations)

**E2E Tests (Optional):**
- Framework: Not currently used; Cypress or Playwright if needed
- Scope: Full service workflows (gateway → Dapr → consumer → DB)
- Would require: Running Docker Compose stack
- Recommendation: Docker Compose test mode or testcontainers

## CI/CD Integration (Future)

**To add to package.json:**
```json
{
  "scripts": {
    "test": "jest",
    "test:watch": "jest --watch",
    "test:coverage": "jest --coverage",
    "test:integration": "jest --testMatch='**/*.integration.test.js'",
    "test:e2e": "cypress run"
  }
}
```

**Jest config file (to create as `jest.config.js`):**
```javascript
module.exports = {
  testEnvironment: "node",
  testMatch: ["**/*.test.js"],
  coveragePathIgnorePatterns: ["/node_modules/"],
  collectCoverageFrom: ["src/**/*.js"],
};
```

---

*Testing analysis: 2026-03-04*

**Note:** This codebase currently has NO tests. This document outlines recommended test structure and patterns to implement. Priority: Start with unit tests for `evaluator.js` and `ruleLoader.js` (core business logic), then add integration tests for API routes.
