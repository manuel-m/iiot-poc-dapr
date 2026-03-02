from datetime import datetime, timezone

OPERATORS = {
    "gt": lambda value, threshold: value > threshold,
    "gte": lambda value, threshold: value >= threshold,
    "lt": lambda value, threshold: value < threshold,
    "lte": lambda value, threshold: value <= threshold,
    "eq": lambda value, threshold: value == threshold,
}


def evaluate(reading: dict, rules: list) -> list:
    triggered = []

    for rule in rules:
        condition = rule["condition"]
        operator = condition["operator"]
        threshold = condition["value"]
        comparator = OPERATORS.get(operator)

        if comparator is None:
            print(f"Unknown operator: {operator} (rule: {rule['ruleId']})")
            continue

        if comparator(reading["value"], threshold):
            message = (
                rule.get("message", "")
                .replace("{threshold}", str(threshold))
                .replace("{unit}", reading.get("unit", ""))
                .replace("{value}", str(reading["value"]))
            )

            triggered.append({
                "ruleId": rule["ruleId"],
                "sensorId": reading.get("sensorId", ""),
                "factoryId": reading.get("factoryId", ""),
                "type": reading.get("type", ""),
                "value": reading["value"],
                "unit": reading.get("unit", ""),
                "threshold": threshold,
                "severity": rule.get("severity", "warning"),
                "message": message,
                "timestamp": datetime.fromisoformat(reading["timestamp"]) if isinstance(reading.get("timestamp"), str) else datetime.now(timezone.utc),
                "createdAt": datetime.now(timezone.utc),
                "acknowledged": False,
                "nodeId": reading.get("nodeId"),
                "qualityCode": reading.get("qualityCode", "Good"),
                "source": reading.get("source", "opcua"),
            })

    return triggered
