const express = require("express");
const {
  OPCUAClient,
  SecurityPolicy,
  MessageSecurityMode,
  TimestampsToReturn,
  AttributeIds,
} = require("node-opcua-client");
const logger = require("./logger");
const { discoverSensorNodes } = require("./discovery");

const APP_PORT = parseInt(process.env.APP_PORT || "3004", 10);
const DAPR_PORT = process.env.DAPR_HTTP_PORT || "3500";
const OPCUA_ENDPOINT = process.env.OPCUA_ENDPOINT || "opc.tcp://opcua-server:4840/UA/IIoTServer";
const PUBSUB_NAME = "sensor-pubsub";
const TOPIC = "sensor-data";
const PUBLISHING_INTERVAL = parseInt(process.env.PUBLISHING_INTERVAL_MS || "1000", 10);
const SAMPLING_INTERVAL = parseInt(process.env.SAMPLING_INTERVAL_MS || "1000", 10);

// Sensor units lookup
const SENSOR_UNITS = {
  temperature: "°C",
  pressure: "bar",
  vibration: "mm/s",
};

let stats = { published: 0, errors: 0 };

async function publishToDapr(data) {
  try {
    const daprUrl = `http://localhost:${DAPR_PORT}/v1.0/publish/${PUBSUB_NAME}/${TOPIC}`;
    const response = await fetch(daprUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      throw new Error(`Dapr publish failed: ${response.status}`);
    }

    stats.published++;
    if (stats.published % 100 === 0) {
      logger.debug({ published: stats.published, errors: stats.errors }, "Gateway stats");
    }
  } catch (err) {
    stats.errors++;
    logger.error({ err }, "Dapr publish error");
  }
}

function mapQualityCode(statusCode) {
  if (!statusCode) return "Good";
  const name = statusCode.name || statusCode.toString();
  if (name.includes("Good")) return "Good";
  if (name.includes("Uncertain")) return "Uncertain";
  return "Bad";
}

async function startGateway() {
  logger.info({ opcuaEndpoint: OPCUA_ENDPOINT }, "Connecting to OPC UA server");

  const client = OPCUAClient.create({
    securityMode: MessageSecurityMode.None,
    securityPolicy: SecurityPolicy.None,
    endpointMustExist: false,
  });

  // Retry connection with backoff
  let connected = false;
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await client.connect(OPCUA_ENDPOINT);
      connected = true;
      logger.info("Connected to OPC UA server");
      break;
    } catch (err) {
      logger.debug({ attempt, maxAttempts: 30, err }, "Connection attempt failed");
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  if (!connected) {
    throw new Error("Failed to connect to OPC UA server after 30 attempts");
  }

  const session = await client.createSession();
  logger.info("OPC UA session created");

  // Discover sensor nodes by browsing address space
  const sensorNodes = await discoverSensorNodes(session);
  if (sensorNodes.length === 0) {
    throw new Error("No sensor nodes discovered");
  }

  // Create subscription
  const subscription = await session.createSubscription2({
    requestedPublishingInterval: PUBLISHING_INTERVAL,
    requestedLifetimeCount: 100,
    requestedMaxKeepAliveCount: 10,
    maxNotificationsPerPublish: 100,
    publishingEnabled: true,
    priority: 1,
  });

  logger.info({ publishingInterval: PUBLISHING_INTERVAL }, "OPC UA subscription created");

  // Create monitored items for each sensor
  for (const sensor of sensorNodes) {
    const machineLog = logger.child({ component: "subscription", machineId: sensor.machineId });

    const monitoredItem = await subscription.monitor(
      {
        nodeId: sensor.nodeId,
        attributeId: AttributeIds.Value,
      },
      {
        samplingInterval: SAMPLING_INTERVAL,
        discardOldest: true,
        queueSize: 10,
      },
      TimestampsToReturn.Both
    );

    monitoredItem.on("changed", (dataValue) => {
      const sensorData = {
        sensorId: `${sensor.machineId}-${sensor.sensorType}-01`,
        machineId: sensor.machineId,
        clusterId: sensor.clusterId,
        factoryId: sensor.clusterId,
        type: sensor.sensorType,
        value: dataValue.value.value,
        unit: SENSOR_UNITS[sensor.sensorType] || "",
        timestamp: new Date().toISOString(),
        isAnomaly: false, // OPC UA server doesn't expose anomaly flag directly
        nodeId: `ns=1;s=${sensor.machineId}.${sensor.sensorType}`,
        qualityCode: mapQualityCode(dataValue.statusCode),
        sourceTimestamp: dataValue.sourceTimestamp
          ? dataValue.sourceTimestamp.toISOString()
          : new Date().toISOString(),
        serverTimestamp: dataValue.serverTimestamp
          ? dataValue.serverTimestamp.toISOString()
          : new Date().toISOString(),
        source: "opcua",
      };

      machineLog.debug({ sensorType: sensor.sensorType, value: sensorData.value }, "Sensor data changed");
      publishToDapr(sensorData);
    });
  }

  logger.info(
    { opcuaEndpoint: OPCUA_ENDPOINT, publishingInterval: PUBLISHING_INTERVAL, samplingInterval: SAMPLING_INTERVAL, sensorCount: sensorNodes.length },
    "Gateway started"
  );

  // Graceful shutdown
  const shutdown = async () => {
    logger.info("Gateway shutting down");
    await subscription.terminate();
    await session.close();
    await client.disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// Express app for health check + Dapr
const app = express();
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok", stats });
});

app.listen(APP_PORT, () => {
  logger.info({ port: APP_PORT }, "OPC UA Gateway health endpoint started");

  // Start OPC UA client after express is up
  startGateway().catch((err) => {
    logger.error({ err }, "Gateway startup error");
  });
});
