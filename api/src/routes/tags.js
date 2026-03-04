const fs = require("fs");
const { Router } = require("express");
const log = require("../logger").child({ component: "routes-tags" });

const router = Router();

const MACHINES_FILE = process.env.MACHINES_FILE || "/app/machines.json";

// Alarm limits per sensor type (SCADA HiHi/Hi/Lo/LoLo)
const ALARM_LIMITS = {
  temperature: { unit: "°C", hiHi: 100, hi: 85, lo: 15, loLo: 5 },
  pressure: { unit: "bar", hiHi: 15, hi: 11, lo: 0.5, loLo: 0.2 },
  vibration: { unit: "mm/s", hiHi: 10, hi: 6, lo: null, loLo: null },
};

function generateTagName(machineId, sensorType) {
  // e.g. machine-001 -> M001, temperature -> TEMP
  const machineNum = machineId.replace("machine-", "");
  const typeMap = { temperature: "TEMP", pressure: "PRESS", vibration: "VIB" };
  return `M${machineNum}_${typeMap[sensorType] || sensorType.toUpperCase()}`;
}

function buildTagRegistry() {
  let config;
  try {
    const raw = fs.readFileSync(MACHINES_FILE, "utf8");
    config = JSON.parse(raw);
  } catch (err) {
    log.error({ err }, "Failed to load machines file for tag registry");
    return [];
  }

  const tags = [];
  for (const machine of config.machines) {
    for (const sensorType of machine.sensorTypes) {
      const limits = ALARM_LIMITS[sensorType] || {};
      tags.push({
        tagName: generateTagName(machine.machineId, sensorType),
        nodeId: `ns=1;s=${machine.machineId}.${sensorType}`,
        machineId: machine.machineId,
        clusterId: machine.clusterId,
        sensorType,
        description: `${sensorType} sensor on ${machine.machineId}`,
        engineeringUnit: limits.unit || "",
        hiHi: limits.hiHi ?? null,
        hi: limits.hi ?? null,
        lo: limits.lo ?? null,
        loLo: limits.loLo ?? null,
      });
    }
  }

  return tags;
}

// GET /api/tags — Full tag registry
router.get("/", (req, res) => {
  const tags = buildTagRegistry();
  log.debug({ count: tags.length }, "Tag registry queried");
  res.json({ data: tags, count: tags.length });
});

// GET /api/tags/:nodeId — Single tag by nodeId (e.g. ns=1;s=machine-001.temperature)
router.get("/:nodeId", (req, res) => {
  const tags = buildTagRegistry();
  const tag = tags.find((t) => t.nodeId === req.params.nodeId);
  if (!tag) {
    return res.status(404).json({ error: "Tag not found" });
  }
  res.json({ data: tag });
});

module.exports = router;
