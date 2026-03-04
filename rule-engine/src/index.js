const express = require("express");
const logger = require("./logger");
const { RuleLoader } = require("./ruleLoader");
const { evaluate } = require("./evaluator");

// --- Configuration ---
const APP_PORT = process.env.APP_PORT || 3003;
const DAPR_PORT = process.env.DAPR_HTTP_PORT || 3500;
const MONGO_URL = process.env.MONGO_URL || "mongodb://localhost:27017";
const MONGO_DB = process.env.MONGO_DB || "iiot-alerts";
const PUBSUB_NAME = "sensor-pubsub";
const ALERTS_TOPIC = "alerts";

// --- Rule loader ---
const ruleLoader = new RuleLoader(MONGO_URL, MONGO_DB);

// --- Express app (Dapr subscriber) ---
const app = express();
app.use(express.json({ type: "*/*" }));

// --- Counters ---
let stats = { processed: 0, alertsTriggered: 0 };

// Dapr subscription declaration
app.get("/dapr/subscribe", (req, res) => {
  res.json([
    {
      pubsubname: PUBSUB_NAME,
      topic: "sensor-data",
      route: "/sensor-data",
    },
  ]);
});

// Dapr pub/sub message handler
app.post("/sensor-data", async (req, res) => {
  try {
    const reading = req.body.data || req.body;
    stats.processed++;

    // Find matching rules
    const matchingRules = ruleLoader.getRulesForSensor(reading.type);
    if (matchingRules.length === 0) {
      return res.json({ status: "SUCCESS" });
    }

    // Evaluate rules
    const alerts = evaluate(reading, matchingRules);

    // Process triggered alerts
    for (const alert of alerts) {
      // Write to MongoDB
      await ruleLoader.writeAlert(alert);

      // Publish to Dapr pub/sub (alerts topic)
      const daprUrl = `http://localhost:${DAPR_PORT}/v1.0/publish/${PUBSUB_NAME}/${ALERTS_TOPIC}`;
      await fetch(daprUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(alert),
      });

      stats.alertsTriggered++;
      logger.info(
        { severity: alert.severity, ruleId: alert.ruleId, sensorId: alert.sensorId, value: alert.value },
        "Alert triggered"
      );
    }

    if (stats.processed % 50 === 0) {
      logger.debug({ processed: stats.processed, alerts: stats.alertsTriggered }, "Rule engine stats");
    }

    logger.debug({ sensorId: reading.sensorId, type: reading.type, value: reading.value }, "Sensor data processed");

    res.json({ status: "SUCCESS" });
  } catch (err) {
    logger.error({ err }, "Rule evaluation failed");
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    rulesLoaded: ruleLoader.rules.length,
    stats,
  });
});

// --- Startup ---
async function start() {
  await ruleLoader.init();

  app.listen(APP_PORT, () => {
    logger.info({ port: APP_PORT, mongoUrl: MONGO_URL, mongoDb: MONGO_DB }, "Rule engine started");
  });
}

start().catch((err) => {
  logger.fatal({ err }, "Fatal startup error");
  process.exit(1);
});

// Graceful shutdown
process.on("SIGINT", async () => {
  logger.info("Rule engine shutting down");
  await ruleLoader.close();
  process.exit(0);
});
