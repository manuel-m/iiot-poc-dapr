import asyncio
import logging
from datetime import datetime, timezone

from asyncua import ua

from .sensor_simulation import generate_value

logger = logging.getLogger("opcua-server")

# In-memory store: { "machine-001.temperature": { value, is_anomaly, timestamp } }
live_values: dict[str, dict] = {}

# Per-machine asyncio task: machineId → Task
machine_tasks: dict[str, asyncio.Task] = {}

# Per-machine config reference: machineId → machine config
machine_configs: dict[str, dict] = {}

# Track running state per machine
machine_states: dict[str, str] = {}

# Variable node references: "machine-001.temperature" → ua.Node
variable_nodes: dict[str, object] = {}


async def build_address_space(server, machines_config: dict):
    idx = await server.register_namespace("IIoTFactory")

    objects = server.nodes.objects

    # Root folder: IIoTFactory
    factory_folder = await objects.add_folder(idx, "IIoTFactory")

    # Group machines by cluster
    cluster_map = {}
    for cluster in machines_config["clusters"]:
        cluster_map[cluster["clusterId"]] = {**cluster, "machines": []}
    for machine in machines_config["machines"]:
        cid = machine["clusterId"]
        if cid in cluster_map:
            cluster_map[cid]["machines"].append(machine)
        machine_configs[machine["machineId"]] = machine

    # Build address space: Factory > Cluster > Machine > Sensor Variables
    for cluster_id, cluster in cluster_map.items():
        cluster_folder = await factory_folder.add_folder(idx, cluster_id)

        for machine in cluster["machines"]:
            machine_obj = await cluster_folder.add_object(idx, machine["machineId"])

            for sensor_type in machine["sensorTypes"]:
                node_id_str = f"{machine['machineId']}.{sensor_type}"

                # Initialize live value
                live_values[node_id_str] = {
                    "value": 0.0,
                    "is_anomaly": False,
                    "timestamp": datetime.now(timezone.utc),
                }

                # Create variable with string NodeId: ns=idx;s=machine-001.temperature
                var_node = await machine_obj.add_variable(
                    ua.NodeId(node_id_str, idx),
                    sensor_type,
                    0.0,
                    varianttype=ua.VariantType.Double,
                )
                await var_node.set_writable()
                variable_nodes[node_id_str] = var_node

    logger.info("Address space built: %d sensor variables", len(live_values))


async def _simulation_loop(machine_id: str, interval_ms: int):
    machine = machine_configs.get(machine_id)
    if not machine:
        return
    interval_s = interval_ms / 1000.0

    while True:
        for sensor_type in machine["sensorTypes"]:
            node_id_str = f"{machine_id}.{sensor_type}"
            value, is_anomaly = generate_value(sensor_type)
            live_values[node_id_str] = {
                "value": value,
                "is_anomaly": is_anomaly,
                "timestamp": datetime.now(timezone.utc),
            }
            # Write to OPC UA variable node
            var_node = variable_nodes.get(node_id_str)
            if var_node:
                dv = ua.DataValue(
                    Value=ua.Variant(value, ua.VariantType.Double),
                    SourceTimestamp=datetime.now(timezone.utc),
                )
                await var_node.set_value(dv)
        await asyncio.sleep(interval_s)


def start_machine_simulation(machine_id: str, interval_ms: int) -> bool:
    # Stop existing task if running
    stop_machine_simulation(machine_id)

    machine = machine_configs.get(machine_id)
    if not machine:
        logger.warning("Unknown machine: %s", machine_id)
        return False

    task = asyncio.create_task(_simulation_loop(machine_id, interval_ms))
    machine_tasks[machine_id] = task
    machine_states[machine_id] = "running"
    logger.info("Simulation started for %s", machine_id)
    return True


def stop_machine_simulation(machine_id: str) -> bool:
    task = machine_tasks.pop(machine_id, None)
    if task:
        task.cancel()
    machine_states[machine_id] = "stopped"
    logger.info("Simulation stopped for %s", machine_id)
    return True


def start_simulation(machines_config: dict, interval_ms: int = 2000):
    for machine in machines_config["machines"]:
        if not machine.get("enabled", True):
            continue
        start_machine_simulation(machine["machineId"], interval_ms)
    logger.info("Sensor simulation started (interval: %dms)", interval_ms)
