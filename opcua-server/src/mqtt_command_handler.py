import asyncio
import json
import logging

import aiomqtt

from .address_space import start_machine_simulation, stop_machine_simulation, machine_states

logger = logging.getLogger("opcua-server")


async def init_mqtt_command_handler(broker_url: str, simulation_interval: int):
    # Parse broker URL: mqtt://host:port → host, port
    url = broker_url.replace("mqtt://", "")
    parts = url.split(":")
    host = parts[0]
    port = int(parts[1]) if len(parts) > 1 else 1883

    while True:
        try:
            async with aiomqtt.Client(host, port) as client:
                logger.info("MQTT connected to %s", broker_url)
                await client.subscribe("factory/commands/+")
                logger.info("Subscribed to factory/commands/+")

                async for message in client.messages:
                    topic = str(message.topic)
                    parts = topic.split("/")
                    machine_id = parts[2] if len(parts) > 2 else None
                    if not machine_id:
                        continue

                    try:
                        payload = json.loads(message.payload.decode())
                    except (json.JSONDecodeError, UnicodeDecodeError):
                        logger.error("Invalid MQTT command payload: %s", message.payload)
                        continue

                    command = payload.get("command")
                    success = False

                    if command == "start":
                        success = start_machine_simulation(machine_id, simulation_interval)
                    elif command == "stop":
                        success = stop_machine_simulation(machine_id)
                    else:
                        logger.warning('Unknown command "%s" for %s', command, machine_id)

                    # Publish status acknowledgment
                    from datetime import datetime, timezone
                    status = machine_states.get(machine_id, "unknown")
                    await client.publish(
                        f"factory/status/{machine_id}",
                        json.dumps({
                            "machineId": machine_id,
                            "status": status,
                            "success": success,
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        }),
                    )

        except aiomqtt.MqttError as e:
            logger.error("MQTT connection error: %s — reconnecting in 5s", e)
            await asyncio.sleep(5)
