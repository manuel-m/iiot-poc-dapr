const ANOMALY_PROBABILITY = 0.1;

const sensorConfigs = {
  temperature: { unit: "°C", min: 20, max: 80, anomalyMin: 90, anomalyMax: 120 },
  pressure: { unit: "bar", min: 1.0, max: 10.0, anomalyMin: 12.0, anomalyMax: 20.0 },
  vibration: { unit: "mm/s", min: 0.5, max: 5.0, anomalyMin: 7.0, anomalyMax: 15.0 },
};

function randomInRange(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 100) / 100;
}

function generateValue(sensorType) {
  const config = sensorConfigs[sensorType];
  if (!config) return { value: 0, isAnomaly: false };

  const isAnomaly = Math.random() < ANOMALY_PROBABILITY;
  const value = isAnomaly
    ? randomInRange(config.anomalyMin, config.anomalyMax)
    : randomInRange(config.min, config.max);

  return { value, isAnomaly };
}

module.exports = { sensorConfigs, generateValue };
