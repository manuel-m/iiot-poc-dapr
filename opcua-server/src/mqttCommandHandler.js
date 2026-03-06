const mqtt = require("mqtt");
const log = require('./logger').child({ component: 'mqtt-handler' });
const {
  startMachineSimulation,
  stopMachineSimulation,
  machineStates,
} = require("./addressSpace");

const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL || "mqtt://localhost:1883";
const SIMULATION_INTERVAL = parseInt(process.env.SIMULATION_INTERVAL_MS || "2000", 10);

function initMqttCommandHandler() {
  const client = mqtt.connect(MQTT_BROKER_URL);

  client.on("connect", () => {
    log.info({ broker: MQTT_BROKER_URL }, "MQTT connected");
    client.subscribe("factory/commands/+", (err) => {
      if (err) {
        log.error({ err }, "MQTT subscribe failed");
      } else {
        log.info({ topic: "factory/commands/+" }, "Subscribed to MQTT commands");
      }
    });
  });

  client.on("message", (topic, message) => {
    // topic: factory/commands/{machineId}
    const parts = topic.split("/");
    const machineId = parts[2];
    if (!machineId) return;

    let payload;
    try {
      payload = JSON.parse(message.toString());
    } catch (err) {
      log.error({ err, topic, message: message.toString() }, "Invalid MQTT command payload");
      return;
    }

    const { command } = payload;
    let success = false;

    if (command === "start") {
      success = startMachineSimulation(machineId, SIMULATION_INTERVAL);
      log.info({ machineId, command }, "Machine command received");
    } else if (command === "stop") {
      success = stopMachineSimulation(machineId);
      log.info({ machineId, command }, "Machine command received");
    } else {
      log.warn({ machineId, command }, "Unknown command received");
    }

    // Publish status acknowledgment
    const status = machineStates.get(machineId) || "unknown";
    client.publish(
      `factory/status/${machineId}`,
      JSON.stringify({ machineId, status, success, timestamp: new Date().toISOString() })
    );
  });

  client.on("error", (err) => {
    log.error({ err }, "MQTT connection error");
  });

  return client;
}

module.exports = { initMqttCommandHandler };
