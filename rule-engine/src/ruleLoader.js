const { MongoClient } = require("mongodb");
const log = require('./logger').child({ component: 'rule-loader' });

class RuleLoader {
  constructor(mongoUrl, dbName) {
    this.mongoUrl = mongoUrl;
    this.dbName = dbName;
    this.rules = [];
    this.client = null;
  }

  async init() {
    this.client = new MongoClient(this.mongoUrl);
    await this.client.connect();

    const db = this.client.db(this.dbName);
    this.rulesCollection = db.collection("rules");
    this.alertsCollection = db.collection("alerts");

    // Create indexes
    await this.alertsCollection.createIndex({ timestamp: -1 });
    await this.alertsCollection.createIndex({ severity: 1, acknowledged: 1 });

    // Load initial rules
    await this.loadRules();

    // Watch for rule changes via Change Stream
    this.watchChanges();

    log.info({ rulesCount: this.rules.length }, "Rule loader initialized");
  }

  async loadRules() {
    this.rules = await this.rulesCollection.find({ enabled: true }).toArray();
    log.info({ rulesCount: this.rules.length }, "Rules loaded from MongoDB");
  }

  watchChanges() {
    const changeStream = this.rulesCollection.watch();
    changeStream.on("change", async () => {
      log.info("Rules collection changed, reloading");
      await this.loadRules();
    });
  }

  getRulesForSensor(sensorType) {
    return this.rules.filter((r) => r.sensorType === sensorType);
  }

  async writeAlert(alert) {
    await this.alertsCollection.insertOne(alert);
  }

  async close() {
    if (this.client) await this.client.close();
  }
}

module.exports = { RuleLoader };
