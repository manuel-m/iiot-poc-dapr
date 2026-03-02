from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

router = APIRouter(prefix="/api/rules")


def _serialize(doc: dict) -> dict:
    doc["_id"] = str(doc["_id"])
    return doc


@router.get("/")
async def get_rules(request: Request):
    try:
        collection = request.app.state.rules_collection
        cursor = collection.find().sort("sensorType", 1)
        rules = await cursor.to_list(length=None)
        rules = [_serialize(r) for r in rules]
        return {"data": rules, "count": len(rules)}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "MongoDB read error"})


@router.post("/", status_code=201)
async def create_rule(request: Request):
    try:
        body = await request.json()
        rule = {
            "ruleId": body.get("ruleId"),
            "name": body.get("name"),
            "sensorType": body.get("sensorType"),
            "condition": body.get("condition"),
            "severity": body.get("severity", "warning"),
            "message": body.get("message", ""),
            "enabled": body.get("enabled", True),
            "createdAt": datetime.now(timezone.utc),
            "updatedAt": datetime.now(timezone.utc),
        }

        collection = request.app.state.rules_collection
        result = await collection.insert_one(rule)
        rule["_id"] = str(result.inserted_id)
        return {"data": rule}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "MongoDB write error"})


@router.put("/{rule_id}")
async def update_rule(request: Request, rule_id: str):
    try:
        body = await request.json()
        updates = {**body, "updatedAt": datetime.now(timezone.utc)}
        updates.pop("_id", None)

        collection = request.app.state.rules_collection
        result = await collection.update_one(
            {"_id": ObjectId(rule_id)},
            {"$set": updates},
        )

        if result.matched_count == 0:
            return JSONResponse(status_code=404, content={"error": "Rule not found"})

        return {"success": True, "message": "Rule updated"}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "MongoDB update error"})


@router.delete("/{rule_id}")
async def delete_rule(request: Request, rule_id: str):
    try:
        collection = request.app.state.rules_collection
        result = await collection.delete_one({"_id": ObjectId(rule_id)})

        if result.deleted_count == 0:
            return JSONResponse(status_code=404, content={"error": "Rule not found"})

        return {"success": True, "message": "Rule deleted"}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "MongoDB delete error"})
