const fs = require("fs");
const { Router } = require("express");
const { getMqttClient } = require("../mqttClient");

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
    console.error("Error GET /machines:", err.message);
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
    console.error("Error GET /machines/clusters:", err.message);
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
      console.error(`MQTT publish error (start ${machineId}):`, err);
      return res.status(500).json({ error: "Failed to send start command" });
    }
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
      console.error(`MQTT publish error (stop ${machineId}):`, err);
      return res.status(500).json({ error: "Failed to send stop command" });
    }
    res.json({ status: "ok", machineId, command: "stop" });
  });
});

module.exports = { router };
