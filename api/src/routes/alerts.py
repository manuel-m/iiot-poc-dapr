from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse

router = APIRouter(prefix="/api/alerts")


def _serialize_alert(alert: dict) -> dict:
    alert["_id"] = str(alert["_id"])
    return alert


@router.get("/")
async def get_alerts(
    request: Request,
    severity: str | None = None,
    limit: int = Query(default=20),
    acknowledged: str | None = None,
):
    try:
        collection = request.app.state.alerts_collection
        filter_query = {}

        if severity:
            filter_query["severity"] = severity
        if acknowledged is not None:
            filter_query["acknowledged"] = acknowledged == "true"

        cursor = collection.find(filter_query).sort("timestamp", -1).limit(limit)
        alerts = await cursor.to_list(length=limit)
        alerts = [_serialize_alert(a) for a in alerts]

        return {"data": alerts, "count": len(alerts)}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "MongoDB read error"})


@router.patch("/{alert_id}/ack")
async def ack_alert(request: Request, alert_id: str):
    try:
        collection = request.app.state.alerts_collection
        result = await collection.update_one(
            {"_id": ObjectId(alert_id)},
            {"$set": {"acknowledged": True, "acknowledgedAt": datetime.now(timezone.utc)}},
        )

        if result.matched_count == 0:
            return JSONResponse(status_code=404, content={"error": "Alert not found"})

        return {"success": True, "message": "Alert acknowledged"}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "MongoDB update error"})


@router.patch("/{alert_id}/shelve")
async def shelve_alert(request: Request, alert_id: str):
    try:
        body = await request.json()
        minutes = body.get("minutes", 30) if body else 30
        shelved_until = datetime.fromtimestamp(
            datetime.now(timezone.utc).timestamp() + minutes * 60,
            tz=timezone.utc,
        )

        collection = request.app.state.alerts_collection
        result = await collection.update_one(
            {"_id": ObjectId(alert_id)},
            {
                "$set": {
                    "shelved": True,
                    "shelvedUntil": shelved_until,
                    "shelvedAt": datetime.now(timezone.utc),
                }
            },
        )

        if result.matched_count == 0:
            return JSONResponse(status_code=404, content={"error": "Alert not found"})

        return {"success": True, "message": f"Alert shelved until {shelved_until.isoformat()}"}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "MongoDB update error"})
