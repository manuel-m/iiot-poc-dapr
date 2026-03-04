const { OPCUAServer, ServerState } = require("node-opcua");
const fs = require("fs");
const path = require("path");
const logger = require("./logger");
const { buildAddressSpace, startSimulation } = require("./addressSpace");
const { initMqttCommandHandler } = require("./mqttCommandHandler");

const PORT = parseInt(process.env.OPCUA_PORT || "4840", 10);
const HOSTNAME = process.env.OPCUA_HOSTNAME || "opcua-server";
const MACHINES_FILE = process.env.MACHINES_FILE || path.join(__dirname, "..", "machines.json");
const SIMULATION_INTERVAL = parseInt(process.env.SIMULATION_INTERVAL_MS || "2000", 10);

async function main() {
  const machinesConfig = JSON.parse(fs.readFileSync(MACHINES_FILE, "utf8"));

  const server = new OPCUAServer({
    port: PORT,
    resourcePath: "/UA/IIoTServer",
    hostname: HOSTNAME,
    alternateHostname: ["localhost"],
    buildInfo: {
      productName: "IIoT OPC UA Server",
      buildNumber: "1.0.0",
      buildDate: new Date(),
    },
  });

  await server.initialize();
  logger.info("OPC UA server initialized");

  // Build the OPC UA information model
  buildAddressSpace(server, machinesConfig);

  await server.start();

  logger.info(
    {
      port: PORT,
      hostname: HOSTNAME,
      machines: machinesConfig.machines.length,
      clusters: machinesConfig.clusters.length,
    },
    "OPC UA server started"
  );

  // Start simulating sensor values
  startSimulation(machinesConfig, SIMULATION_INTERVAL);

  // Connect to MQTT broker for machine start/stop commands
  initMqttCommandHandler();

  // Graceful shutdown
  process.on("SIGINT", async () => {
    logger.info("OPC UA server shutting down");
    await server.shutdown();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    logger.info("OPC UA server shutting down");
    await server.shutdown();
    process.exit(0);
  });
}

main().catch((err) => {
  logger.fatal({ err }, "Fatal startup error");
  process.exit(1);
});
