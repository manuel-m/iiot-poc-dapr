import os
import logging
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from influxdb_client import InfluxDBClient, Point, WritePrecision
from influxdb_client.client.write_api import SYNCHRONOUS

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("consumer")

# --- Configuration ---
INFLUX_URL = os.getenv("INFLUX_URL", "http://localhost:8086")
INFLUX_TOKEN = os.getenv("INFLUX_TOKEN", "my-super-secret-token")
INFLUX_ORG = os.getenv("INFLUX_ORG", "iiot-poc")
INFLUX_BUCKET = os.getenv("INFLUX_BUCKET", "sensors")

# --- Counters ---
stats = {"processed": 0, "influx_writes": 0}


@asynccontextmanager
async def lifespan(app: FastAPI):
    client = InfluxDBClient(url=INFLUX_URL, token=INFLUX_TOKEN, org=INFLUX_ORG)
    write_api = client.write_api(write_options=SYNCHRONOUS)
    app.state.influx_client = client
    app.state.write_api = write_api
    logger.info("Consumer started")
    logger.info("  InfluxDB: %s (bucket: %s)", INFLUX_URL, INFLUX_BUCKET)
    logger.info("--- Consumer active, waiting for Dapr pub/sub messages ---")
    yield
    write_api.close()
    client.close()
    logger.info("Consumer stopped.")


app = FastAPI(lifespan=lifespan)


def write_to_influx(write_api, data: dict):
    point = (
        Point("sensor_reading")
        .tag("factory", data.get("factoryId", ""))
        .tag("sensor_type", data.get("type", ""))
        .tag("sensor_id", data.get("sensorId", ""))
        .tag("node_id", data.get("nodeId", ""))
        .tag("quality_code", data.get("qualityCode", "Good"))
        .tag("source", data.get("source", "opcua"))
        .field("value", float(data.get("value", 0)))
        .field("is_anomaly", bool(data.get("isAnomaly", False)))
        .time(
            datetime.fromisoformat(
                data.get("sourceTimestamp") or data.get("timestamp") or datetime.utcnow().isoformat()
            ),
            WritePrecision.MS,
        )
    )
    write_api.write(bucket=INFLUX_BUCKET, record=point)
    stats["influx_writes"] += 1


# Dapr subscription declaration
@app.get("/dapr/subscribe")
async def dapr_subscribe():
    return [
        {
            "pubsubname": "sensor-pubsub",
            "topic": "sensor-data",
            "route": "/sensor-data",
        }
    ]


# Dapr pub/sub message handler
@app.post("/sensor-data")
async def sensor_data(request: Request):
    try:
        body = await request.json()
        data = body.get("data", body)

        write_to_influx(request.app.state.write_api, data)
        stats["processed"] += 1

        if stats["processed"] % 10 == 0:
            logger.info(
                "Stats: %d processed, %d InfluxDB writes",
                stats["processed"],
                stats["influx_writes"],
            )

        return {"status": "SUCCESS"}
    except Exception as e:
        logger.error("Message processing error: %s", e)
        return JSONResponse(status_code=500, content={"error": str(e)})


# Health check
@app.get("/health")
async def health():
    return {"status": "ok", "stats": stats}
