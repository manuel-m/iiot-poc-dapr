const { Router } = require("express");
const { InfluxDB } = require("@influxdata/influxdb-client");
const log = require("../logger").child({ component: "routes-sensors" });

const router = Router();

// --- InfluxDB configuration ---
const influxClient = new InfluxDB({
  url: process.env.INFLUX_URL || "http://localhost:8086",
  token: process.env.INFLUX_TOKEN || "my-super-secret-token",
});
const queryApi = influxClient.getQueryApi(
  process.env.INFLUX_ORG || "iiot-poc"
);

// GET /api/sensors/latest — Latest values for each sensor
router.get("/latest", async (req, res) => {
  try {
    const query = `
      from(bucket: "sensors")
        |> range(start: -5m)
        |> filter(fn: (r) => r._measurement == "sensor_reading")
        |> filter(fn: (r) => r._field == "value")
        |> group(columns: ["sensor_type"])
        |> last()
    `;

    const results = [];
    await new Promise((resolve, reject) => {
      queryApi.queryRows(query, {
        next(row, tableMeta) {
          results.push(tableMeta.toObject(row));
        },
        error: reject,
        complete: resolve,
      });
    });

    const latest = results.map((r) => ({
      sensorType: r.sensor_type,
      factory: r.factory,
      sensorId: r.sensor_id,
      value: r._value,
      timestamp: r._time,
    }));

    log.debug({ count: latest.length }, "Sensor data queried");
    res.json({ data: latest });
  } catch (err) {
    log.error({ err }, "Sensor query failed");
    res.status(500).json({ error: "InfluxDB read error" });
  }
});

// GET /api/sensors/history?type=temperature&range=1h
router.get("/history", async (req, res) => {
  try {
    const { type = "temperature", range = "1h" } = req.query;

    // Validate range parameter (prevent Flux injection)
    const validRanges = ["5m", "15m", "30m", "1h", "6h", "24h"];
    const safeRange = validRanges.includes(range) ? range : "1h";

    const validTypes = ["temperature", "pressure", "vibration"];
    const safeType = validTypes.includes(type) ? type : "temperature";

    const query = `
      from(bucket: "sensors")
        |> range(start: -${safeRange})
        |> filter(fn: (r) => r._measurement == "sensor_reading")
        |> filter(fn: (r) => r.sensor_type == "${safeType}")
        |> filter(fn: (r) => r._field == "value")
        |> aggregateWindow(every: 10s, fn: mean, createEmpty: false)
    `;

    const results = [];
    await new Promise((resolve, reject) => {
      queryApi.queryRows(query, {
        next(row, tableMeta) {
          results.push(tableMeta.toObject(row));
        },
        error: reject,
        complete: resolve,
      });
    });

    const history = results.map((r) => ({
      value: Math.round(r._value * 100) / 100,
      timestamp: r._time,
    }));

    log.debug({ count: history.length, type: safeType, range: safeRange }, "Sensor data queried");
    res.json({ type: safeType, range: safeRange, data: history });
  } catch (err) {
    log.error({ err }, "Sensor query failed");
    res.status(500).json({ error: "InfluxDB read error" });
  }
});

module.exports = router;
