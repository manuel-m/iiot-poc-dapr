import os
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient

from .ws_handler import websocket_endpoint, broadcast
from .mqtt_client import close_mqtt
from .routes import alerts, rules, sensors, tags, machines

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("api")

PORT = int(os.getenv("PORT", "3002"))
MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
MONGO_DB = os.getenv("MONGO_DB", "iiot-alerts")

_start_time = time.time()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize MongoDB
    mongo_client = AsyncIOMotorClient(MONGO_URL)
    db = mongo_client[MONGO_DB]
    app.state.mongo_client = mongo_client
    app.state.alerts_collection = db["alerts"]
    app.state.rules_collection = db["rules"]
    logger.info("API connected to MongoDB (alerts, rules)")

    logger.info("API started on http://localhost:%d", PORT)
    logger.info("  REST: http://localhost:%d/api", PORT)
    logger.info("  WS:   ws://localhost:%d/ws", PORT)
    logger.info("  Dapr pub/sub: sensor-data + alerts topics")
    yield

    await close_mqtt()
    mongo_client.close()


app = FastAPI(lifespan=lifespan)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount route routers
app.include_router(alerts.router)
app.include_router(rules.router)
app.include_router(sensors.router)
app.include_router(tags.router)
app.include_router(machines.router)


# Health check
@app.get("/api/health")
async def health():
    return {"status": "ok", "uptime": time.time() - _start_time}


# WebSocket endpoint
@app.websocket("/ws")
async def ws_endpoint(websocket: WebSocket):
    await websocket_endpoint(websocket)


# --- Dapr subscription declaration ---
@app.get("/dapr/subscribe")
async def dapr_subscribe():
    return [
        {
            "pubsubname": "sensor-pubsub",
            "topic": "sensor-data",
            "route": "/sensor-data",
        },
        {
            "pubsubname": "sensor-pubsub",
            "topic": "alerts",
            "route": "/alerts-sub",
        },
    ]


# --- Dapr pub/sub handlers ---
@app.post("/sensor-data")
async def sensor_data_handler(request: Request):
    body = await request.json()
    sensor_data = body.get("data", body)
    broadcast("sensor:data", sensor_data)
    return {"status": "SUCCESS"}


@app.post("/alerts-sub")
async def alerts_sub_handler(request: Request):
    body = await request.json()
    alert_data = body.get("data", body)
    broadcast("sensor:alert", alert_data)
    return {"status": "SUCCESS"}
