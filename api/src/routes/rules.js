const { Router } = require("express");
const { ObjectId } = require("mongodb");

const router = Router();

let rulesCollection;

function initRules(db) {
  rulesCollection = db.collection("rules");
  console.log("API connected to MongoDB (rules)");
}

// GET /api/rules — List all rules
router.get("/", async (req, res) => {
  try {
    const rules = await rulesCollection.find().sort({ sensorType: 1 }).toArray();
    res.json({ data: rules, count: rules.length });
  } catch (err) {
    console.error("Error GET /rules:", err.message);
    res.status(500).json({ error: "MongoDB read error" });
  }
});

// POST /api/rules — Create a new rule
router.post("/", async (req, res) => {
  try {
    const { ruleId, name, sensorType, condition, severity, message, enabled } = req.body;

    const rule = {
      ruleId,
      name,
      sensorType,
      condition,
      severity: severity || "warning",
      message: message || "",
      enabled: enabled !== false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await rulesCollection.insertOne(rule);
    res.status(201).json({ data: { ...rule, _id: result.insertedId } });
  } catch (err) {
    console.error("Error POST /rules:", err.message);
    res.status(500).json({ error: "MongoDB write error" });
  }
});

// PUT /api/rules/:id — Update a rule
router.put("/:id", async (req, res) => {
  try {
    const updates = { ...req.body, updatedAt: new Date() };
    delete updates._id; // prevent overwriting _id

    const result = await rulesCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: updates }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: "Rule not found" });
    }

    res.json({ success: true, message: "Rule updated" });
  } catch (err) {
    console.error("Error PUT /rules/:id:", err.message);
    res.status(500).json({ error: "MongoDB update error" });
  }
});

// DELETE /api/rules/:id — Delete a rule
router.delete("/:id", async (req, res) => {
  try {
    const result = await rulesCollection.deleteOne({
      _id: new ObjectId(req.params.id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: "Rule not found" });
    }

    res.json({ success: true, message: "Rule deleted" });
  } catch (err) {
    console.error("Error DELETE /rules/:id:", err.message);
    res.status(500).json({ error: "MongoDB delete error" });
  }
});

module.exports = { router, initRules };