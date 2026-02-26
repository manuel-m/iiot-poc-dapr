const express = require("express");

const APP_PORT = process.env.APP_PORT || 3000;
const DAPR_PORT = process.env.DAPR_HTTP_PORT || 3500;
const PUBSUB_NAME = "sensor-pubsub";
const TOPIC = "sensor-data";

const app = express();
app.use(express.json());

// --- Dapr input binding callback ---
// Dapr invokes this route when a message arrives on the mqtt-sensor-binding
app.post("/mqtt-sensor-binding", async (req, res) => {
  try {
    const sensorData = req.body;

    // Publish to Dapr pub/sub
    const daprUrl = `http://localhost:${DAPR_PORT}/v1.0/publish/${PUBSUB_NAME}/${TOPIC}`;
    const response = await fetch(daprUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sensorData),
    });

    if (!response.ok) {
      throw new Error(`Dapr publish failed: ${response.status}`);
    }

    console.log(`-> ${sensorData.type || "unknown"} relayed to ${TOPIC}`);
    res.status(200).json({ status: "ok" });
  } catch (err) {
    console.error("Relay error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- Health check ---
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.listen(APP_PORT, () => {
  console.log(`Bridge listening on port ${APP_PORT}`);
  console.log(`  Dapr sidecar: http://localhost:${DAPR_PORT}`);
  console.log(`  Pub/sub: ${PUBSUB_NAME} → topic: ${TOPIC}`);
  console.log("--- Waiting for MQTT messages via Dapr binding ---");
});

