const mqtt = require("mqtt");
const log = require("./logger").child({ component: "mqtt" });

const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL || "mqtt://localhost:1883";

let client = null;

function getMqttClient() {
  if (!client) {
    client = mqtt.connect(MQTT_BROKER_URL);
    client.on("connect", () => {
      log.info({ broker: MQTT_BROKER_URL }, "MQTT connected");
    });
    client.on("error", (err) => {
      log.error({ err }, "MQTT connection error");
    });
  }
  return client;
}

module.exports = { getMqttClient };
