import logging

from asyncua import ua

logger = logging.getLogger("opcua-gateway")


async def discover_sensor_nodes(client) -> list[dict]:
    """
    Browse the OPC UA address space from the IIoTFactory folder
    to discover all sensor variable NodeIds.

    Returns a list of: { nodeId, browseName, clusterId, machineId, sensorType }
    """
    discovered = []

    # Browse Objects folder to find IIoTFactory
    objects_node = client.nodes.objects
    children = await objects_node.get_children()

    factory_node = None
    for child in children:
        browse_name = await child.read_browse_name()
        if browse_name.Name == "IIoTFactory":
            factory_node = child
            break

    if factory_node is None:
        logger.warning("IIoTFactory folder not found in address space")
        return discovered

    # Browse clusters
    clusters = await factory_node.get_children()

    for cluster_node in clusters:
        cluster_browse_name = await cluster_node.read_browse_name()
        cluster_id = cluster_browse_name.Name

        # Browse machines in this cluster
        machines = await cluster_node.get_children()

        for machine_node in machines:
            machine_browse_name = await machine_node.read_browse_name()
            machine_id = machine_browse_name.Name

            # Browse sensor variables in this machine
            sensors = await machine_node.get_children()

            for sensor_node in sensors:
                node_class = await sensor_node.read_node_class()
                if node_class == ua.NodeClass.Variable:
                    sensor_browse_name = await sensor_node.read_browse_name()
                    discovered.append({
                        "nodeId": sensor_node.nodeid.to_string(),
                        "browseName": sensor_browse_name.Name,
                        "clusterId": cluster_id,
                        "machineId": machine_id,
                        "sensorType": sensor_browse_name.Name,
                    })

    logger.info("Discovered %d sensor nodes via browse", len(discovered))
    return discovered
