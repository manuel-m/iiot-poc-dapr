import random

ANOMALY_PROBABILITY = 0.1

SENSOR_CONFIGS = {
    "temperature": {"unit": "°C", "min": 20, "max": 80, "anomaly_min": 90, "anomaly_max": 120},
    "pressure": {"unit": "bar", "min": 1.0, "max": 10.0, "anomaly_min": 12.0, "anomaly_max": 20.0},
    "vibration": {"unit": "mm/s", "min": 0.5, "max": 5.0, "anomaly_min": 7.0, "anomaly_max": 15.0},
}


def random_in_range(min_val: float, max_val: float) -> float:
    return round(random.uniform(min_val, max_val), 2)


def generate_value(sensor_type: str) -> tuple[float, bool]:
    config = SENSOR_CONFIGS.get(sensor_type)
    if config is None:
        return 0.0, False

    is_anomaly = random.random() < ANOMALY_PROBABILITY
    if is_anomaly:
        value = random_in_range(config["anomaly_min"], config["anomaly_max"])
    else:
        value = random_in_range(config["min"], config["max"])

    return value, is_anomaly
