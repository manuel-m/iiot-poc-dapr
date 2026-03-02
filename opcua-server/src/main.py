import asyncio
import json
import logging
import os
import signal

from asyncua import Server

from .address_space import build_address_space, start_simulation
from .mqtt_command_handler import init_mqtt_command_handler

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("opcua-server")

PORT = int(os.getenv("OPCUA_PORT", "4840"))
HOSTNAME = os.getenv("OPCUA_HOSTNAME", "opcua-server")
MACHINES_FILE = os.getenv("MACHINES_FILE", os.path.join(os.path.dirname(__file__), "..", "machines.json"))
SIMULATION_INTERVAL = int(os.getenv("SIMULATION_INTERVAL_MS", "2000"))
MQTT_BROKER_URL = os.getenv("MQTT_BROKER_URL", "mqtt://localhost:1883")


async def main():
    with open(MACHINES_FILE, "r") as f:
        machines_config = json.load(f)

    server = Server()
    await server.init()
    server.set_endpoint(f"opc.tcp://{HOSTNAME}:{PORT}/UA/IIoTServer")
    server.set_server_name("IIoT OPC UA Server")

    # Build the OPC UA information model
    await build_address_space(server, machines_config)

    async with server:
        endpoint_url = f"opc.tcp://{HOSTNAME}:{PORT}/UA/IIoTServer"
        logger.info("OPC UA Server started on %s", endpoint_url)
        logger.info("  Port: %d", PORT)
        logger.info("  Resource path: /UA/IIoTServer")
        logger.info("  Machines: %d", len(machines_config["machines"]))
        logger.info("  Clusters: %d", len(machines_config["clusters"]))

        # Start simulating sensor values
        start_simulation(machines_config, SIMULATION_INTERVAL)

        # Connect to MQTT broker for machine start/stop commands
        mqtt_task = asyncio.create_task(init_mqtt_command_handler(MQTT_BROKER_URL, SIMULATION_INTERVAL))

        logger.info("--- OPC UA Server running, press Ctrl+C to stop ---")

        # Wait for shutdown signal
        stop_event = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(sig, stop_event.set)

        await stop_event.wait()
        logger.info("Shutting down OPC UA server...")
        mqtt_task.cancel()

    logger.info("OPC UA server stopped.")


if __name__ == "__main__":
    asyncio.run(main())
