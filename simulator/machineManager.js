const { sensors, generateReading } = require("./sensorGenerator");

class MachineManager {
  constructor(mqttClient, machines, clusters) {
    this.mqttClient = mqttClient;
    this.machines = new Map();
    this.clusters = clusters;

    for (const machine of machines) {
      this.machines.set(machine.machineId, {
        config: machine,
        cluster: machine.clusterId,
        intervalHandle: null,
        running: false,
      });
    }
  }

  startMachine(machineId) {
    const entry = this.machines.get(machineId);
    if (!entry || entry.running) return;

    const { config } = entry;
    const intervalMs = config.intervalMs || 2000;

    entry.intervalHandle = setInterval(() => {
      for (const sensor of sensors) {
        if (!config.sensorTypes.includes(sensor.type)) continue;

        const reading = generateReading(sensor, machineId, config.clusterId);
        const topic = `sensors/${config.clusterId}/${machineId}/${sensor.type}`;

        this.mqttClient.publish(topic, JSON.stringify(reading), { qos: 1 }, (err) => {
          if (err) {
            console.error(`Publish error ${topic}:`, err.message);
          } else {
            const flag = reading.isAnomaly ? " !! ANOMALY" : "";
            console.log(`-> ${topic} : ${reading.value} ${reading.unit}${flag}`);
          }
        });
      }
    }, intervalMs);

    entry.running = true;
    this.publishStatus(machineId, "online");
  }

  stopMachine(machineId) {
    const entry = this.machines.get(machineId);
    if (!entry || !entry.running) return;

    clearInterval(entry.intervalHandle);
    entry.intervalHandle = null;
    entry.running = false;
    this.publishStatus(machineId, "offline");
  }

  publishStatus(machineId, status) {
    const entry = this.machines.get(machineId);
    if (!entry) return;

    const payload = {
      machineId,
      clusterId: entry.config.clusterId,
      status,
      timestamp: new Date().toISOString(),
    };

    const topic = `status/${machineId}`;
    this.mqttClient.publish(topic, JSON.stringify(payload), { qos: 1 });
    console.log(`[STATUS] ${machineId}: ${status}`);
  }

  handleCommand(machineId, payload) {
    const entry = this.machines.get(machineId);
    if (!entry) {
      console.warn(`Unknown machine: ${machineId}`);
      return;
    }

    let cmd;
    try {
      cmd = typeof payload === "string" ? JSON.parse(payload) : payload;
    } catch {
      console.error(`Invalid command payload for ${machineId}:`, payload);
      return;
    }

    if (cmd.command === "start") {
      console.log(`[CMD] Starting ${machineId}`);
      this.startMachine(machineId);
    } else if (cmd.command === "stop") {
      console.log(`[CMD] Stopping ${machineId}`);
      this.stopMachine(machineId);
    } else {
      console.warn(`Unknown command for ${machineId}: ${cmd.command}`);
    }
  }

  startAll() {
    for (const [machineId, entry] of this.machines) {
      if (entry.config.enabled !== false) {
        this.startMachine(machineId);
      }
    }
    console.log(`Started ${this.runningCount()} machines`);
  }

  stopAll() {
    for (const [machineId, entry] of this.machines) {
      if (entry.running) {
        this.stopMachine(machineId);
      }
    }
    console.log("All machines stopped");
  }

  runningCount() {
    let count = 0;
    for (const entry of this.machines.values()) {
      if (entry.running) count++;
    }
    return count;
  }
}

module.exports = MachineManager;
