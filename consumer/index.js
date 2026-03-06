const express = require("express");
const { InfluxDB, Point } = require("@influxdata/influxdb-client");
const logger = require("./logger");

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
    const data = req.body.data || req.body;

    logger.debug(
      { sensorId: data.sensorId, value: data.value, type: data.type },
      "Sensor data received"
    );

    writeToInflux(data);
    stats.processed++;

    if (stats.processed % 100 === 0) {
      logger.debug(
        { processed: stats.processed, errors: stats.influxWrites },
        "Consumer stats"
      );
      await writeApi.flush();
    }

    logger.debug({ status: "SUCCESS" }, "Dapr message acknowledged");
    res.json({ status: "SUCCESS" });
  } catch (err) {
    logger.error({ err }, "InfluxDB write failed");
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", stats });
});

app.listen(APP_PORT, () => {
  logger.info(
    { port: APP_PORT, influxUrl: config.influx.url, bucket: config.influx.bucket },
    "Consumer started"
  );
});

// Graceful shutdown
process.on("SIGINT", async () => {
  logger.info("Consumer shutting down");
  await writeApi.close();
  process.exit(0);
});
