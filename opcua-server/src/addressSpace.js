const {
  DataType,
  Variant,
  StatusCodes,
  UAObjectType,
} = require("node-opcua");
const log = require('./logger').child({ component: 'address-space' });
const { generateValue } = require("./sensorSimulation");

// In-memory store: { "machine-001.temperature": { value, isAnomaly, timestamp } }
const liveValues = {};

// Per-machine interval map: machineId → intervalId
const machineIntervals = new Map();

// Per-machine config reference: machineId → machine config object
const machineConfigs = new Map();

// Track running state per machine
const machineStates = new Map();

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
    // Store config for per-machine control
    machineConfigs.set(machine.machineId, machine);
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

  log.info(
    { machines: machinesConfig.machines.length, sensorsPerMachine: 3 },
    "Address space created"
  );

  return { namespace, liveValues };
}

function startMachineSimulation(machineId, intervalMs) {
  // Stop existing interval if running
  stopMachineSimulation(machineId);

  const machine = machineConfigs.get(machineId);
  if (!machine) {
    log.warn({ machineId }, "Unknown machine");
    return false;
  }

  const id = setInterval(() => {
    for (const sensorType of machine.sensorTypes) {
      const nodeIdStr = `${machineId}.${sensorType}`;
      const { value, isAnomaly } = generateValue(sensorType);
      liveValues[nodeIdStr] = {
        value,
        isAnomaly,
        timestamp: new Date(),
      };
    }
  }, intervalMs);

  machineIntervals.set(machineId, id);
  machineStates.set(machineId, "running");
  log.info({ machineId }, "Simulation started");
  return true;
}

function stopMachineSimulation(machineId) {
  const id = machineIntervals.get(machineId);
  if (id) {
    clearInterval(id);
    machineIntervals.delete(machineId);
  }
  machineStates.set(machineId, "stopped");
  log.info({ machineId }, "Simulation stopped");
  return true;
}

// Start all enabled machines
function startSimulation(machinesConfig, intervalMs = 2000) {
  for (const machine of machinesConfig.machines) {
    if (!machine.enabled) continue;
    startMachineSimulation(machine.machineId, intervalMs);
  }
  log.info({ intervalMs, machines: machinesConfig.machines.filter(m => m.enabled).length }, "Sensor simulation started");
}

module.exports = {
  buildAddressSpace,
  startSimulation,
  startMachineSimulation,
  stopMachineSimulation,
  machineStates,
  liveValues,
};
