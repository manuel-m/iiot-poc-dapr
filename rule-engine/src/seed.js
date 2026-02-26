const { MongoClient } = require("mongodb");

const MONGO_URL = process.env.MONGO_URL || "mongodb://localhost:27017";
const MONGO_DB = process.env.MONGO_DB || "iiot-alerts";

const defaultRules = [
  {
    ruleId: "rule-temp-high",
    name: "High Temperature Alert",
    sensorType: "temperature",
    condition: { operator: "gt", value: 85 },
    severity: "critical",
    message: "Temperature exceeds {threshold} {unit}",
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    ruleId: "rule-pressure-high",
    name: "High Pressure Alert",
    sensorType: "pressure",
    condition: { operator: "gt", value: 11 },
    severity: "critical",
    message: "Pressure exceeds {threshold} {unit}",
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    ruleId: "rule-vibration-high",
    name: "High Vibration Alert",
    sensorType: "vibration",
    condition: { operator: "gt", value: 6 },
    severity: "warning",
    message: "Vibration exceeds {threshold} {unit}",
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

async function seed() {
  const client = new MongoClient(MONGO_URL);
  await client.connect();

  const db = client.db(MONGO_DB);
  const rulesCollection = db.collection("rules");

  // Upsert each rule by ruleId
  for (const rule of defaultRules) {
    await rulesCollection.updateOne(
      { ruleId: rule.ruleId },
      { $setOnInsert: rule },
      { upsert: true }
    );
    console.log(`Seeded: ${rule.ruleId} (${rule.name})`);
  }

  console.log(`\nDone. ${defaultRules.length} default rules seeded.`);
  await client.close();
}

seed().catch((err) => {
  console.error("Seed error:", err);
  process.exit(1);
});