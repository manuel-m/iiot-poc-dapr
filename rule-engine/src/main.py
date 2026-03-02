import os
import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .evaluator import evaluate
from .rule_loader import RuleLoader

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("rule-engine")

# --- Configuration ---
APP_PORT = int(os.getenv("APP_PORT", "3003"))
DAPR_PORT = os.getenv("DAPR_HTTP_PORT", "3500")
MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
MONGO_DB = os.getenv("MONGO_DB", "iiot-alerts")
PUBSUB_NAME = "sensor-pubsub"
ALERTS_TOPIC = "alerts"

# --- Counters ---
stats = {"processed": 0, "alerts_triggered": 0}

rule_loader = RuleLoader(MONGO_URL, MONGO_DB)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await rule_loader.init()
    app.state.http_client = httpx.AsyncClient()
    logger.info("Rule Engine started on port %s", APP_PORT)
    logger.info("  MongoDB: %s/%s", MONGO_URL, MONGO_DB)
    logger.info("  Dapr sidecar: http://localhost:%s", DAPR_PORT)
    logger.info("  Rules loaded: %d", len(rule_loader.rules))
    logger.info("--- Rule Engine active, waiting for sensor data ---")
    yield
    await app.state.http_client.aclose()
    await rule_loader.close()
    logger.info("Rule Engine stopped.")


app = FastAPI(lifespan=lifespan)


# Dapr subscription declaration
@app.get("/dapr/subscribe")
async def dapr_subscribe():
    return [
        {
            "pubsubname": PUBSUB_NAME,
            "topic": "sensor-data",
            "route": "/sensor-data",
        }
    ]


# Dapr pub/sub message handler
@app.post("/sensor-data")
async def sensor_data(request: Request):
    try:
        body = await request.json()
        reading = body.get("data", body)
        stats["processed"] += 1

        # Find matching rules
        matching_rules = rule_loader.get_rules_for_sensor(reading.get("type", ""))
        if not matching_rules:
            return {"status": "SUCCESS"}

        # Evaluate rules
        alerts = evaluate(reading, matching_rules)

        # Process triggered alerts
        for alert in alerts:
            # Write to MongoDB
            await rule_loader.write_alert(alert)

            # Publish to Dapr pub/sub (alerts topic)
            dapr_url = f"http://localhost:{DAPR_PORT}/v1.0/publish/{PUBSUB_NAME}/{ALERTS_TOPIC}"
            # Convert datetime objects to ISO strings for JSON serialization
            alert_payload = {
                k: v.isoformat() if hasattr(v, "isoformat") else v
                for k, v in alert.items()
                if k != "_id"
            }
            await request.app.state.http_client.post(
                dapr_url,
                json=alert_payload,
            )

            stats["alerts_triggered"] += 1
            logger.info("ALERT [%s]: %s", alert["severity"], alert["message"])

        if stats["processed"] % 30 == 0:
            logger.info(
                "Stats: %d evaluated, %d alerts triggered",
                stats["processed"],
                stats["alerts_triggered"],
            )

        return {"status": "SUCCESS"}
    except Exception as e:
        logger.error("Processing error: %s", e)
        return JSONResponse(status_code=500, content={"error": str(e)})


# Health check
@app.get("/health")
async def health():
    return {
        "status": "ok",
        "rulesLoaded": len(rule_loader.rules),
        "stats": stats,
    }
