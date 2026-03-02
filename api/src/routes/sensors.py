import os

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse
from influxdb_client import InfluxDBClient

router = APIRouter(prefix="/api/sensors")

INFLUX_URL = os.getenv("INFLUX_URL", "http://localhost:8086")
INFLUX_TOKEN = os.getenv("INFLUX_TOKEN", "my-super-secret-token")
INFLUX_ORG = os.getenv("INFLUX_ORG", "iiot-poc")

influx_client = InfluxDBClient(url=INFLUX_URL, token=INFLUX_TOKEN, org=INFLUX_ORG)
query_api = influx_client.query_api()

VALID_RANGES = {"5m", "15m", "30m", "1h", "6h", "24h"}
VALID_TYPES = {"temperature", "pressure", "vibration"}


@router.get("/latest")
async def get_latest():
    try:
        query = '''
            from(bucket: "sensors")
                |> range(start: -5m)
                |> filter(fn: (r) => r._measurement == "sensor_reading")
                |> filter(fn: (r) => r._field == "value")
                |> group(columns: ["sensor_type"])
                |> last()
        '''

        tables = query_api.query(query)
        results = []
        for table in tables:
            for record in table.records:
                results.append({
                    "sensorType": record.values.get("sensor_type", ""),
                    "factory": record.values.get("factory", ""),
                    "sensorId": record.values.get("sensor_id", ""),
                    "value": record.get_value(),
                    "timestamp": record.get_time().isoformat() if record.get_time() else None,
                })

        return {"data": results}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "InfluxDB read error"})


@router.get("/history")
async def get_history(
    type: str = Query(default="temperature"),
    range: str = Query(default="1h"),
):
    try:
        safe_range = range if range in VALID_RANGES else "1h"
        safe_type = type if type in VALID_TYPES else "temperature"

        query = f'''
            from(bucket: "sensors")
                |> range(start: -{safe_range})
                |> filter(fn: (r) => r._measurement == "sensor_reading")
                |> filter(fn: (r) => r.sensor_type == "{safe_type}")
                |> filter(fn: (r) => r._field == "value")
                |> aggregateWindow(every: 10s, fn: mean, createEmpty: false)
        '''

        tables = query_api.query(query)
        results = []
        for table in tables:
            for record in table.records:
                value = record.get_value()
                results.append({
                    "value": round(value * 100) / 100 if value is not None else None,
                    "timestamp": record.get_time().isoformat() if record.get_time() else None,
                })

        return {"type": safe_type, "range": safe_range, "data": results}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "InfluxDB read error"})
