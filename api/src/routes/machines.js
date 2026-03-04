const fs = require("fs");
const { Router } = require("express");
const { getMqttClient } = require("../mqttClient");
const log = require("../logger").child({ component: "routes-machines" });

const router = Router();

const MACHINES_FILE = process.env.MACHINES_FILE || "/app/machines.json";

function loadConfig() {
  const raw = fs.readFileSync(MACHINES_FILE, "utf8");
  return JSON.parse(raw);
}

// GET /api/machines — List all machines with cluster info
router.get("/", (req, res) => {
  try {
    const config = loadConfig();
    const clusterMap = {};
    for (const c of config.clusters) {
      clusterMap[c.clusterId] = c.name;
    }

    const machines = config.machines.map((m) => ({
      ...m,
      clusterName: clusterMap[m.clusterId] || m.clusterId,
    }));

    res.json({ data: machines, count: machines.length });
  } catch (err) {
    log.error({ err }, "Failed to load machines config");
    res.status(500).json({ error: "Failed to load machines config" });
  }
});

// GET /api/machines/clusters — List clusters with machine counts
router.get("/clusters", (req, res) => {
  try {
    const config = loadConfig();
    const clusters = config.clusters.map((c) => ({
      ...c,
      machineCount: config.machines.filter((m) => m.clusterId === c.clusterId).length,
    }));

    res.json({ data: clusters, count: clusters.length });
  } catch (err) {
    log.error({ err }, "Failed to load clusters config");
    res.status(500).json({ error: "Failed to load machines config" });
  }
});

// POST /api/machines/:machineId/start — Send start command via MQTT
router.post("/:machineId/start", (req, res) => {
  const { machineId } = req.params;
  const client = getMqttClient();
  const topic = `factory/commands/${machineId}`;
  const payload = JSON.stringify({ command: "start" });

  client.publish(topic, payload, (err) => {
    if (err) {
      log.error({ err, machineId }, "Machine command failed");
      return res.status(500).json({ error: "Failed to send start command" });
    }
    log.info({ machineId, action: "start" }, "Machine command sent");
    res.json({ status: "ok", machineId, command: "start" });
  });
});

// POST /api/machines/:machineId/stop — Send stop command via MQTT
router.post("/:machineId/stop", (req, res) => {
  const { machineId } = req.params;
  const client = getMqttClient();
  const topic = `factory/commands/${machineId}`;
  const payload = JSON.stringify({ command: "stop" });

  client.publish(topic, payload, (err) => {
    if (err) {
      log.error({ err, machineId }, "Machine command failed");
      return res.status(500).json({ error: "Failed to send stop command" });
    }
    log.info({ machineId, action: "stop" }, "Machine command sent");
    res.json({ status: "ok", machineId, command: "stop" });
  });
});

module.exports = { router };
