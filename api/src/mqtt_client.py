import asyncio
import json
import logging
import os

import aiomqtt

logger = logging.getLogger("api")

MQTT_BROKER_URL = os.getenv("MQTT_BROKER_URL", "mqtt://localhost:1883")

_mqtt_client: aiomqtt.Client | None = None
_mqtt_lock = asyncio.Lock()


def _parse_broker_url(url: str) -> tuple[str, int]:
    url = url.replace("mqtt://", "")
    parts = url.split(":")
    host = parts[0]
    port = int(parts[1]) if len(parts) > 1 else 1883
    return host, port


async def get_mqtt_client() -> aiomqtt.Client:
    global _mqtt_client
    if _mqtt_client is None:
        async with _mqtt_lock:
            if _mqtt_client is None:
                host, port = _parse_broker_url(MQTT_BROKER_URL)
                _mqtt_client = aiomqtt.Client(host, port)
                await _mqtt_client.__aenter__()
                logger.info("MQTT connected to %s", MQTT_BROKER_URL)
    return _mqtt_client


async def publish_command(machine_id: str, command: str):
    client = await get_mqtt_client()
    topic = f"factory/commands/{machine_id}"
    payload = json.dumps({"command": command})
    await client.publish(topic, payload)


async def close_mqtt():
    global _mqtt_client
    if _mqtt_client is not None:
        try:
            await _mqtt_client.__aexit__(None, None, None)
        except Exception:
            pass
        _mqtt_client = None
