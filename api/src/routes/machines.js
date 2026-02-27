const fs = require("fs");
const { Router } = require("express");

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

// POST /api/machines/:machineId/start — Not available (OPC UA server manages simulation)
router.post("/:machineId/start", (req, res) => {
  res.status(501).json({ error: "Machine control not available — OPC UA server manages all simulation" });
});

// POST /api/machines/:machineId/stop — Not available (OPC UA server manages simulation)
router.post("/:machineId/stop", (req, res) => {
  res.status(501).json({ error: "Machine control not available — OPC UA server manages all simulation" });
});

module.exports = { router };
