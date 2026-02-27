const express = require("express");
const cors = require("cors");
const http = require("http");
const { WebSocketServer } = require("ws");
const sensorsRouter = require("./routes/sensors");
const { router: alertsRouter, initMongo } = require("./routes/alerts");
const { router: rulesRouter, initRules } = require("./routes/rules");
const tagsRouter = require("./routes/tags");
const { router: machinesRouter } = require("./routes/machines");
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
  app.use("/api/tags", tagsRouter);
  app.use("/api/machines", machinesRouter);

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