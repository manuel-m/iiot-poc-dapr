import os
from datetime import datetime, timezone

from pymongo import MongoClient

MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
MONGO_DB = os.getenv("MONGO_DB", "iiot-alerts")

default_rules = [
    {
        "ruleId": "rule-temp-high",
        "name": "High Temperature Alert",
        "sensorType": "temperature",
        "condition": {"operator": "gt", "value": 85},
        "severity": "critical",
        "message": "Temperature exceeds {threshold} {unit}",
        "enabled": True,
        "createdAt": datetime.now(timezone.utc),
        "updatedAt": datetime.now(timezone.utc),
    },
    {
        "ruleId": "rule-pressure-high",
        "name": "High Pressure Alert",
        "sensorType": "pressure",
        "condition": {"operator": "gt", "value": 11},
        "severity": "critical",
        "message": "Pressure exceeds {threshold} {unit}",
        "enabled": True,
        "createdAt": datetime.now(timezone.utc),
        "updatedAt": datetime.now(timezone.utc),
    },
    {
        "ruleId": "rule-vibration-high",
        "name": "High Vibration Alert",
        "sensorType": "vibration",
        "condition": {"operator": "gt", "value": 6},
        "severity": "warning",
        "message": "Vibration exceeds {threshold} {unit}",
        "enabled": True,
        "createdAt": datetime.now(timezone.utc),
        "updatedAt": datetime.now(timezone.utc),
    },
]


def seed():
    client = MongoClient(MONGO_URL)
    db = client[MONGO_DB]
    rules_collection = db["rules"]

    for rule in default_rules:
        rules_collection.update_one(
            {"ruleId": rule["ruleId"]},
            {"$setOnInsert": rule},
            upsert=True,
        )
        print(f"Seeded: {rule['ruleId']} ({rule['name']})")

    print(f"\nDone. {len(default_rules)} default rules seeded.")
    client.close()


if __name__ == "__main__":
    seed()
