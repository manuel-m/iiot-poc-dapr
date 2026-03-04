const { Router } = require("express");
const { MongoClient, ObjectId } = require("mongodb");
const log = require("../logger").child({ component: "routes-alerts" });

const router = Router();

// --- MongoDB connection ---
let alertsCollection;

async function initMongo() {
  const url = process.env.MONGO_URL || "mongodb://localhost:27017";
  const client = new MongoClient(url);
  await client.connect();
  const db = client.db(process.env.MONGO_DB || "iiot-alerts");
  alertsCollection = db.collection("alerts");
  log.info("API connected to MongoDB (alerts)");
  return db;
}

// GET /api/alerts?severity=critical&limit=20
router.get("/", async (req, res) => {
  try {
    const { severity, limit = "20", acknowledged } = req.query;
    const filter = {};

    if (severity) filter.severity = severity;
    if (acknowledged !== undefined) filter.acknowledged = acknowledged === "true";

    const alerts = await alertsCollection
      .find(filter)
      .sort({ timestamp: -1 })
      .limit(parseInt(limit, 10))
      .toArray();

    log.debug({ count: alerts.length }, "Alerts queried");
    res.json({ data: alerts, count: alerts.length });
  } catch (err) {
    log.error({ err }, "Alert query failed");
    res.status(500).json({ error: "MongoDB read error" });
  }
});

// PATCH /api/alerts/:id/ack — Acknowledge an alert
router.patch("/:id/ack", async (req, res) => {
  try {
    const result = await alertsCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      {
        $set: {
          acknowledged: true,
          acknowledgedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: "Alert not found" });
    }

    res.json({ success: true, message: "Alert acknowledged" });
  } catch (err) {
    log.error({ err }, "Alert acknowledge failed");
    res.status(500).json({ error: "MongoDB update error" });
  }
});

// PATCH /api/alerts/:id/shelve — Shelve an alert for N minutes
router.patch("/:id/shelve", async (req, res) => {
  try {
    const { minutes = 30 } = req.body || {};
    const shelvedUntil = new Date(Date.now() + minutes * 60 * 1000);

    const result = await alertsCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      {
        $set: {
          shelved: true,
          shelvedUntil,
          shelvedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: "Alert not found" });
    }

    res.json({ success: true, message: `Alert shelved until ${shelvedUntil.toISOString()}` });
  } catch (err) {
    log.error({ err }, "Alert shelve failed");
    res.status(500).json({ error: "MongoDB update error" });
  }
});

module.exports = { router, initMongo };
