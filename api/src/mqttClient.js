const mqtt = require("mqtt");

const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL || "mqtt://localhost:1883";

let client = null;

function getMqttClient() {
  if (!client) {
    client = mqtt.connect(MQTT_BROKER_URL);
    client.on("connect", () => {
      console.log(`MQTT connected to ${MQTT_BROKER_URL}`);
    });
    client.on("error", (err) => {
      console.error("MQTT connection error:", err.message);
    });
  }
  return client;
}

module.exports = { getMqttClient };
