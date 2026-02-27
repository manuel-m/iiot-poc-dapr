const mqtt = require("mqtt");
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
    console.log(`MQTT connected to ${MQTT_BROKER_URL}`);
    client.subscribe("factory/commands/+", (err) => {
      if (err) {
        console.error("MQTT subscribe error:", err);
      } else {
        console.log("Subscribed to factory/commands/+");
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
      console.error("Invalid MQTT command payload:", message.toString());
      return;
    }

    const { command } = payload;
    let success = false;

    if (command === "start") {
      success = startMachineSimulation(machineId, SIMULATION_INTERVAL);
    } else if (command === "stop") {
      success = stopMachineSimulation(machineId);
    } else {
      console.warn(`Unknown command "${command}" for ${machineId}`);
    }

    // Publish status acknowledgment
    const status = machineStates.get(machineId) || "unknown";
    client.publish(
      `factory/status/${machineId}`,
      JSON.stringify({ machineId, status, success, timestamp: new Date().toISOString() })
    );
  });

  client.on("error", (err) => {
    console.error("MQTT connection error:", err.message);
  });

  return client;
}

module.exports = { initMqttCommandHandler };
