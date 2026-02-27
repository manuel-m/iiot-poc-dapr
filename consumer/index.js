const express = require("express");
const { InfluxDB, Point } = require("@influxdata/influxdb-client");

// --- Configuration ---
const APP_PORT = process.env.APP_PORT || 3001;
const config = {
  influx: {
    url: process.env.INFLUX_URL || "http://localhost:8086",
    token: process.env.INFLUX_TOKEN || "my-super-secret-token",
    org: process.env.INFLUX_ORG || "iiot-poc",
    bucket: process.env.INFLUX_BUCKET || "sensors",
  },
};

// --- InfluxDB client ---
const influxClient = new InfluxDB({
  url: config.influx.url,
  token: config.influx.token,
});
const writeApi = influxClient.getWriteApi(
  config.influx.org,
  config.influx.bucket,
  "ms"
);

// --- Counters ---
let stats = { processed: 0, influxWrites: 0 };

// --- Write to InfluxDB ---
function writeToInflux(data) {
  const point = new Point("sensor_reading")
    .tag("factory", data.factoryId)
    .tag("sensor_type", data.type)
    .tag("sensor_id", data.sensorId)
    .tag("node_id", data.nodeId || "")
    .tag("quality_code", data.qualityCode || "Good")
    .tag("source", data.source || "opcua")
    .floatField("value", data.value)
    .booleanField("is_anomaly", data.isAnomaly)
    .timestamp(new Date(data.sourceTimestamp || data.timestamp));

  writeApi.writePoint(point);
  stats.influxWrites++;
}

// --- Express app (Dapr subscriber) ---
const app = express();
app.use(express.json({ type: "*/*" }));

// Dapr subscription declaration
app.get("/dapr/subscribe", (req, res) => {
  res.json([
    {
      pubsubname: "sensor-pubsub",
      topic: "sensor-data",
      route: "/sensor-data",
    },
  ]);
});

// Dapr pub/sub message handler
app.post("/sensor-data", async (req, res) => {
  try {
    console.log("RAW BODY:", JSON.stringify(req.body, null, 2));
    const data = req.body.data || req.body;

    writeToInflux(data);
    stats.processed++;

    if (stats.processed % 10 === 0) {
      console.log(
        `Stats: ${stats.processed} processed, ${stats.influxWrites} InfluxDB writes`
      );
      await writeApi.flush();
    }

    res.json({ status: "SUCCESS" });
  } catch (err) {
    console.error("Message processing error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", stats });
});

app.listen(APP_PORT, () => {
  console.log(`Consumer listening on port ${APP_PORT}`);
  console.log(`  InfluxDB: ${config.influx.url} (bucket: ${config.influx.bucket})`);
  console.log("--- Consumer active, waiting for Dapr pub/sub messages ---");
});

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\nStopping consumer...");
  await writeApi.close();
  console.log("Consumer stopped.");
  process.exit(0);
});
