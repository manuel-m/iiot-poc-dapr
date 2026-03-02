import asyncio
import os
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import httpx
from asyncua import Client
from fastapi import FastAPI

from .discovery import discover_sensor_nodes

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("opcua-gateway")

APP_PORT = int(os.getenv("APP_PORT", "3004"))
DAPR_PORT = os.getenv("DAPR_HTTP_PORT", "3500")
OPCUA_ENDPOINT = os.getenv("OPCUA_ENDPOINT", "opc.tcp://opcua-server:4840/UA/IIoTServer")
PUBSUB_NAME = "sensor-pubsub"
TOPIC = "sensor-data"
PUBLISHING_INTERVAL = int(os.getenv("PUBLISHING_INTERVAL_MS", "1000"))
SAMPLING_INTERVAL = int(os.getenv("SAMPLING_INTERVAL_MS", "1000"))

SENSOR_UNITS = {
    "temperature": "°C",
    "pressure": "bar",
    "vibration": "mm/s",
}

stats = {"published": 0, "errors": 0}


def map_quality_code(status_code) -> str:
    if status_code is None:
        return "Good"
    name = str(status_code)
    if "Good" in name:
        return "Good"
    if "Uncertain" in name:
        return "Uncertain"
    return "Bad"


class SubHandler:
    """OPC UA subscription handler for data change notifications."""

    def __init__(self, sensor_map: dict, http_client: httpx.AsyncClient):
        self.sensor_map = sensor_map
        self.http_client = http_client

    def datachange_notification(self, node, val, data):
        """Called synchronously by asyncua on data change."""
        node_id_str = node.nodeid.to_string()
        sensor = self.sensor_map.get(node_id_str)
        if not sensor:
            return

        now = datetime.now(timezone.utc).isoformat()
        source_ts = now
        server_ts = now

        if data and data.monitored_item and data.monitored_item.Value:
            dv = data.monitored_item.Value
            if dv.SourceTimestamp:
                source_ts = dv.SourceTimestamp.isoformat()
            if dv.ServerTimestamp:
                server_ts = dv.ServerTimestamp.isoformat()
            quality_code = map_quality_code(dv.StatusCode)
        else:
            quality_code = "Good"

        sensor_data = {
            "sensorId": f"{sensor['machineId']}-{sensor['sensorType']}-01",
            "machineId": sensor["machineId"],
            "clusterId": sensor["clusterId"],
            "factoryId": sensor["clusterId"],
            "type": sensor["sensorType"],
            "value": val if isinstance(val, (int, float)) else 0.0,
            "unit": SENSOR_UNITS.get(sensor["sensorType"], ""),
            "timestamp": now,
            "isAnomaly": False,
            "nodeId": sensor["nodeId"],
            "qualityCode": quality_code,
            "sourceTimestamp": source_ts,
            "serverTimestamp": server_ts,
            "source": "opcua",
        }

        asyncio.create_task(self._publish(sensor_data))

    async def _publish(self, sensor_data: dict):
        try:
            dapr_url = f"http://localhost:{DAPR_PORT}/v1.0/publish/{PUBSUB_NAME}/{TOPIC}"
            response = await self.http_client.post(dapr_url, json=sensor_data)
            response.raise_for_status()

            stats["published"] += 1
            if stats["published"] % 50 == 0:
                logger.info("Stats: %d published, %d errors", stats["published"], stats["errors"])
        except Exception as e:
            stats["errors"] += 1
            logger.error("Dapr publish error: %s", e)


async def start_gateway(http_client: httpx.AsyncClient):
    logger.info("Connecting to OPC UA server: %s", OPCUA_ENDPOINT)

    opcua_client = Client(url=OPCUA_ENDPOINT)
    opcua_client.set_security_string("")

    # Retry connection with backoff
    connected = False
    for attempt in range(1, 31):
        try:
            await opcua_client.connect()
            connected = True
            logger.info("Connected to OPC UA server")
            break
        except Exception as e:
            logger.info("Connection attempt %d/30 failed: %s", attempt, e)
            await asyncio.sleep(3)

    if not connected:
        raise RuntimeError("Failed to connect to OPC UA server after 30 attempts")

    # Discover sensor nodes by browsing address space
    sensor_nodes = await discover_sensor_nodes(opcua_client)
    if not sensor_nodes:
        raise RuntimeError("No sensor nodes discovered")

    # Build node ID → sensor info map
    sensor_map = {s["nodeId"]: s for s in sensor_nodes}

    # Create subscription
    handler = SubHandler(sensor_map, http_client)
    subscription = await opcua_client.create_subscription(PUBLISHING_INTERVAL, handler)

    # Monitor all sensor nodes
    nodes = [opcua_client.get_node(s["nodeId"]) for s in sensor_nodes]
    await subscription.subscribe_data_change(nodes, sampling_interval=SAMPLING_INTERVAL, queuesize=10)

    logger.info("Monitoring %d sensor nodes", len(sensor_nodes))

    return opcua_client, subscription


@asynccontextmanager
async def lifespan(app: FastAPI):
    http_client = httpx.AsyncClient()
    app.state.http_client = http_client

    try:
        opcua_client, subscription = await start_gateway(http_client)
        app.state.opcua_client = opcua_client
        app.state.subscription = subscription
    except Exception as e:
        logger.error("Gateway startup error: %s", e)
        app.state.opcua_client = None
        app.state.subscription = None

    logger.info("OPC UA Gateway health endpoint on port %d", APP_PORT)
    yield

    if app.state.subscription:
        await app.state.subscription.delete()
    if app.state.opcua_client:
        await app.state.opcua_client.disconnect()
    await http_client.aclose()
    logger.info("OPC UA gateway stopped.")


app = FastAPI(lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "stats": stats}
