const {
  DataType,
  Variant,
  StatusCodes,
  UAObjectType,
} = require("node-opcua");
const { generateValue } = require("./sensorSimulation");

// In-memory store: { "machine-001.temperature": { value, isAnomaly, timestamp } }
const liveValues = {};

function buildAddressSpace(server, machinesConfig) {
  const addressSpace = server.engine.addressSpace;
  const namespace = addressSpace.getOwnNamespace(); // ns=1

  // Root folder: IIoTFactory
  const factoryFolder = namespace.addFolder(addressSpace.rootFolder.objects, {
    browseName: "IIoTFactory",
  });

  // Group machines by cluster
  const clusterMap = {};
  for (const cluster of machinesConfig.clusters) {
    clusterMap[cluster.clusterId] = {
      ...cluster,
      machines: [],
    };
  }
  for (const machine of machinesConfig.machines) {
    if (clusterMap[machine.clusterId]) {
      clusterMap[machine.clusterId].machines.push(machine);
    }
  }

  // Build address space: Factory > Cluster > Machine > Sensor Variables
  for (const [clusterId, cluster] of Object.entries(clusterMap)) {
    const clusterFolder = namespace.addFolder(factoryFolder, {
      browseName: clusterId,
    });

    for (const machine of cluster.machines) {
      const machineObj = namespace.addObject({
        organizedBy: clusterFolder,
        browseName: machine.machineId,
      });

      for (const sensorType of machine.sensorTypes) {
        const nodeIdStr = `${machine.machineId}.${sensorType}`;

        // Initialize live value
        liveValues[nodeIdStr] = {
          value: 0,
          isAnomaly: false,
          timestamp: new Date(),
        };

        namespace.addVariable({
          componentOf: machineObj,
          browseName: sensorType,
          nodeId: `s=${nodeIdStr}`,
          dataType: DataType.Double,
          minimumSamplingInterval: 1000,
          value: {
            get() {
              const entry = liveValues[nodeIdStr];
              return new Variant({
                dataType: DataType.Double,
                value: entry ? entry.value : 0,
              });
            },
          },
        });
      }
    }
  }

  console.log(
    `Address space built: ${Object.keys(liveValues).length} sensor variables`
  );

  return { namespace, liveValues };
}

// Update all live values on a timer
function startSimulation(machinesConfig, intervalMs = 2000) {
  setInterval(() => {
    for (const machine of machinesConfig.machines) {
      if (!machine.enabled) continue;
      for (const sensorType of machine.sensorTypes) {
        const nodeIdStr = `${machine.machineId}.${sensorType}`;
        const { value, isAnomaly } = generateValue(sensorType);
        liveValues[nodeIdStr] = {
          value,
          isAnomaly,
          timestamp: new Date(),
        };
      }
    }
  }, intervalMs);

  console.log(`Sensor simulation started (interval: ${intervalMs}ms)`);
}

module.exports = { buildAddressSpace, startSimulation, liveValues };
