const ANOMALY_PROBABILITY = 0.1;

const sensors = [
  {
    type: "temperature",
    unit: "°C",
    min: 20,
    max: 80,
    anomalyMin: 90,
    anomalyMax: 120,
  },
  {
    type: "pressure",
    unit: "bar",
    min: 1.0,
    max: 10.0,
    anomalyMin: 12.0,
    anomalyMax: 20.0,
  },
  {
    type: "vibration",
    unit: "mm/s",
    min: 0.5,
    max: 5.0,
    anomalyMin: 7.0,
    anomalyMax: 15.0,
  },
];

function randomInRange(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 100) / 100;
}

function generateReading(sensor, machineId, clusterId) {
  const isAnomaly = Math.random() < ANOMALY_PROBABILITY;
  const value = isAnomaly
    ? randomInRange(sensor.anomalyMin, sensor.anomalyMax)
    : randomInRange(sensor.min, sensor.max);

  const now = new Date().toISOString();

  return {
    sensorId: `${machineId}-${sensor.type}-01`,
    machineId,
    clusterId,
    factoryId: clusterId,
    type: sensor.type,
    value,
    unit: sensor.unit,
    timestamp: now,
    isAnomaly,
    nodeId: `ns=1;s=${machineId}.${sensor.type}`,
    qualityCode: isAnomaly ? "Uncertain" : "Good",
    sourceTimestamp: now,
    serverTimestamp: now,
    source: "opcua",
  };
}

module.exports = { sensors, generateReading };
