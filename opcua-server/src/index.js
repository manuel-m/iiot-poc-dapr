const { OPCUAServer, ServerState } = require("node-opcua");
const fs = require("fs");
const path = require("path");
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

  // Build the OPC UA information model
  buildAddressSpace(server, machinesConfig);

  await server.start();

  const endpointUrl = server.getEndpointUrl();
  console.log(`OPC UA Server started on ${endpointUrl}`);
  console.log(`  Port: ${PORT}`);
  console.log(`  Resource path: /UA/IIoTServer`);
  console.log(`  Machines: ${machinesConfig.machines.length}`);
  console.log(`  Clusters: ${machinesConfig.clusters.length}`);

  // Start simulating sensor values
  startSimulation(machinesConfig, SIMULATION_INTERVAL);

  // Connect to MQTT broker for machine start/stop commands
  initMqttCommandHandler();

  console.log("--- OPC UA Server running, press Ctrl+C to stop ---");

  // Graceful shutdown
  process.on("SIGINT", async () => {
    console.log("\nShutting down OPC UA server...");
    await server.shutdown();
    console.log("OPC UA server stopped.");
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await server.shutdown();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
