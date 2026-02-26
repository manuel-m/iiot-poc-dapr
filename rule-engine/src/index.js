const express = require("express");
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
      console.log(
        `ALERT [${alert.severity}]: ${alert.message}`
      );
    }

    if (stats.processed % 30 === 0) {
      console.log(
        `Stats: ${stats.processed} evaluated, ${stats.alertsTriggered} alerts triggered`
      );
    }

    res.json({ status: "SUCCESS" });
  } catch (err) {
    console.error("Processing error:", err.message);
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
    console.log(`Rule Engine listening on port ${APP_PORT}`);
    console.log(`  MongoDB: ${MONGO_URL}/${MONGO_DB}`);
    console.log(`  Dapr sidecar: http://localhost:${DAPR_PORT}`);
    console.log(`  Rules loaded: ${ruleLoader.rules.length}`);
    console.log("--- Rule Engine active, waiting for sensor data ---");
  });
}

start().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\nStopping Rule Engine...");
  await ruleLoader.close();
  console.log("Rule Engine stopped.");
  process.exit(0);
});