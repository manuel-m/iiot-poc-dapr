import json
import os

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from ..mqtt_client import publish_command

router = APIRouter(prefix="/api/machines")

MACHINES_FILE = os.getenv("MACHINES_FILE", "/app/machines.json")


def load_config() -> dict:
    with open(MACHINES_FILE, "r") as f:
        return json.load(f)


@router.get("/")
async def get_machines():
    try:
        config = load_config()
        cluster_map = {c["clusterId"]: c["name"] for c in config["clusters"]}

        machines = [
            {**m, "clusterName": cluster_map.get(m["clusterId"], m["clusterId"])}
            for m in config["machines"]
        ]

        return {"data": machines, "count": len(machines)}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Failed to load machines config"})


@router.get("/clusters")
async def get_clusters():
    try:
        config = load_config()
        clusters = [
            {
                **c,
                "machineCount": sum(1 for m in config["machines"] if m["clusterId"] == c["clusterId"]),
            }
            for c in config["clusters"]
        ]

        return {"data": clusters, "count": len(clusters)}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Failed to load machines config"})


@router.post("/{machine_id}/start")
async def start_machine(machine_id: str):
    try:
        await publish_command(machine_id, "start")
        return {"status": "ok", "machineId": machine_id, "command": "start"}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Failed to send start command"})


@router.post("/{machine_id}/stop")
async def stop_machine(machine_id: str):
    try:
        await publish_command(machine_id, "stop")
        return {"status": "ok", "machineId": machine_id, "command": "stop"}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Failed to send stop command"})
