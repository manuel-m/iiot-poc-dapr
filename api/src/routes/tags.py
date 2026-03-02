import json
import os

from fastapi import APIRouter
from fastapi.responses import JSONResponse

router = APIRouter(prefix="/api/tags")

MACHINES_FILE = os.getenv("MACHINES_FILE", "/app/machines.json")

ALARM_LIMITS = {
    "temperature": {"unit": "°C", "hiHi": 100, "hi": 85, "lo": 15, "loLo": 5},
    "pressure": {"unit": "bar", "hiHi": 15, "hi": 11, "lo": 0.5, "loLo": 0.2},
    "vibration": {"unit": "mm/s", "hiHi": 10, "hi": 6, "lo": None, "loLo": None},
}

TYPE_MAP = {"temperature": "TEMP", "pressure": "PRESS", "vibration": "VIB"}


def generate_tag_name(machine_id: str, sensor_type: str) -> str:
    machine_num = machine_id.replace("machine-", "")
    return f"M{machine_num}_{TYPE_MAP.get(sensor_type, sensor_type.upper())}"


def build_tag_registry() -> list[dict]:
    try:
        with open(MACHINES_FILE, "r") as f:
            config = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return []

    tags = []
    for machine in config["machines"]:
        for sensor_type in machine["sensorTypes"]:
            limits = ALARM_LIMITS.get(sensor_type, {})
            tags.append({
                "tagName": generate_tag_name(machine["machineId"], sensor_type),
                "nodeId": f"ns=2;s={machine['machineId']}.{sensor_type}",
                "machineId": machine["machineId"],
                "clusterId": machine["clusterId"],
                "sensorType": sensor_type,
                "description": f"{sensor_type} sensor on {machine['machineId']}",
                "engineeringUnit": limits.get("unit", ""),
                "hiHi": limits.get("hiHi"),
                "hi": limits.get("hi"),
                "lo": limits.get("lo"),
                "loLo": limits.get("loLo"),
            })

    return tags


@router.get("/")
async def get_tags():
    tags = build_tag_registry()
    return {"data": tags, "count": len(tags)}


@router.get("/{node_id:path}")
async def get_tag(node_id: str):
    tags = build_tag_registry()
    tag = next((t for t in tags if t["nodeId"] == node_id), None)
    if tag is None:
        return JSONResponse(status_code=404, content={"error": "Tag not found"})
    return {"data": tag}
