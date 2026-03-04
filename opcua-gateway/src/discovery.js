const { AttributeIds, NodeClass, DataType } = require("node-opcua-client");
const logger = require("./logger");
const log = logger.child({ component: "discovery" });

/**
 * Browse the OPC UA address space from the IIoTFactory folder
 * to discover all sensor variable NodeIds.
 *
 * Returns an array of: { nodeId, browseName, clusterId, machineId, sensorType }
 */
async function discoverSensorNodes(session) {
  const discovered = [];

  // Browse Objects folder to find IIoTFactory
  const objectsNodeId = "ns=0;i=85"; // Objects folder
  const topLevel = await session.browse(objectsNodeId);

  const factoryRef = topLevel.references.find(
    (ref) => ref.browseName.name === "IIoTFactory"
  );
  if (!factoryRef) {
    log.warn("IIoTFactory folder not found in address space");
    return discovered;
  }

  // Browse clusters
  const clusters = await session.browse(factoryRef.nodeId.toString());

  for (const clusterRef of clusters.references) {
    const clusterId = clusterRef.browseName.name;

    // Browse machines in this cluster
    const machines = await session.browse(clusterRef.nodeId.toString());

    for (const machineRef of machines.references) {
      const machineId = machineRef.browseName.name;

      // Browse sensor variables in this machine
      const sensors = await session.browse(machineRef.nodeId.toString());

      for (const sensorRef of sensors.references) {
        if (sensorRef.nodeClass === NodeClass.Variable) {
          discovered.push({
            nodeId: sensorRef.nodeId.toString(),
            browseName: sensorRef.browseName.name,
            clusterId,
            machineId,
            sensorType: sensorRef.browseName.name,
          });
        }
      }
    }
  }

  log.info({ count: discovered.length }, "Sensor nodes discovered via browse");
  return discovered;
}

module.exports = { discoverSensorNodes };
