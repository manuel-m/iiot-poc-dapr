const fs = require("fs");
const { Router } = require("express");

const router = Router();

let mqttClient = null;
const MACHINES_FILE = process.env.MACHINES_FILE || "/app/machines.json";

function initMachines(mqtt) {
  mqttClient = mqtt;
}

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
  if (!mqttClient || !mqttClient.connected) {
    return res.status(503).json({ error: "MQTT not connected" });
  }

  const topic = `commands/${machineId}/control`;
  mqttClient.publish(topic, JSON.stringify({ command: "start" }), { qos: 1 }, (err) => {
    if (err) {
      return res.status(500).json({ error: "Failed to publish command" });
    }
    res.json({ success: true, message: `Start command sent to ${machineId}` });
  });
});

// POST /api/machines/:machineId/stop — Send stop command via MQTT
router.post("/:machineId/stop", (req, res) => {
  const { machineId } = req.params;
  if (!mqttClient || !mqttClient.connected) {
    return res.status(503).json({ error: "MQTT not connected" });
  }

  const topic = `commands/${machineId}/control`;
  mqttClient.publish(topic, JSON.stringify({ command: "stop" }), { qos: 1 }, (err) => {
    if (err) {
      return res.status(500).json({ error: "Failed to publish command" });
    }
    res.json({ success: true, message: `Stop command sent to ${machineId}` });
  });
});

module.exports = { router, initMachines };
