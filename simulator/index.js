const mqtt = require("mqtt");

// --- Configuration ---
const MQTT_BROKER = process.env.MQTT_BROKER || "mqtt://localhost:1883";
const FACTORY_ID = process.env.FACTORY_ID || "factory-1";
const INTERVAL_MS = parseInt(process.env.INTERVAL_MS, 10) || 2000;
const ANOMALY_PROBABILITY = 0.1; // 10% chance of abnormal value

// --- Sensor definitions ---
const sensors = [
  {
    type: "temperature",
    unit: "°C",
    min: 20,
    max: 80,
    anomalyMin: 90,
    anomalyMax: 120,
  },
  {
    type: "pressure",
    unit: "bar",
    min: 1.0,
    max: 10.0,
    anomalyMin: 12.0,
    anomalyMax: 20.0,
  },
  {
    type: "vibration",
    unit: "mm/s",
    min: 0.5,
    max: 5.0,
    anomalyMin: 7.0,
    anomalyMax: 15.0,
  },
];

// --- Utility functions ---
function randomInRange(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 100) / 100;
}

function generateReading(sensor) {
  const isAnomaly = Math.random() < ANOMALY_PROBABILITY;
  const value = isAnomaly
    ? randomInRange(sensor.anomalyMin, sensor.anomalyMax)
    : randomInRange(sensor.min, sensor.max);

  return {
    sensorId: `${FACTORY_ID}-${sensor.type}-01`,
    factoryId: FACTORY_ID,
    type: sensor.type,
    value,
    unit: sensor.unit,
    timestamp: new Date().toISOString(),
    isAnomaly,
  };
}

// --- MQTT connection ---
const client = mqtt.connect(MQTT_BROKER, {
  clientId: `simulator-${FACTORY_ID}-${Date.now()}`,
  clean: true,
});

client.on("connect", () => {
  console.log(`Connected to MQTT broker: ${MQTT_BROKER}`);
  console.log(`  Factory: ${FACTORY_ID}`);
  console.log(`  Interval: ${INTERVAL_MS}ms`);
  console.log(`  Anomaly probability: ${ANOMALY_PROBABILITY * 100}%`);
  console.log("---");

  // Publish data at regular intervals
  setInterval(() => {
    sensors.forEach((sensor) => {
      const reading = generateReading(sensor);
      const topic = `sensors/${FACTORY_ID}/${sensor.type}`;

      client.publish(topic, JSON.stringify(reading), { qos: 1 }, (err) => {
        if (err) {
          console.error(`Publish error ${topic}:`, err.message);
        } else {
          const flag = reading.isAnomaly ? " !! ANOMALY" : "";
          console.log(
            `-> ${topic} : ${reading.value} ${reading.unit}${flag}`
          );
        }
      });
    });
  }, INTERVAL_MS);
});

client.on("error", (err) => {
  console.error("MQTT error:", err.message);
});

client.on("offline", () => {
  console.warn("Disconnected from MQTT broker. Reconnecting...");
});

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\nStopping simulator...");
  client.end(false, () => process.exit(0));
});