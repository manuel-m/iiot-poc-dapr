const log = require('./logger').child({ component: 'evaluator' });

const OPERATORS = {
  gt: (value, threshold) => value > threshold,
  gte: (value, threshold) => value >= threshold,
  lt: (value, threshold) => value < threshold,
  lte: (value, threshold) => value <= threshold,
  eq: (value, threshold) => value === threshold,
};

function evaluate(reading, rules) {
  const triggered = [];

  for (const rule of rules) {
    const { operator, value: threshold } = rule.condition;
    const comparator = OPERATORS[operator];

    if (!comparator) {
      log.warn({ operator, ruleId: rule.ruleId }, "Unknown operator in rule");
      continue;
    }

    if (comparator(reading.value, threshold)) {
      const message = rule.message
        .replace("{threshold}", threshold)
        .replace("{unit}", reading.unit || "")
        .replace("{value}", reading.value);

      triggered.push({
        ruleId: rule.ruleId,
        sensorId: reading.sensorId,
        factoryId: reading.factoryId,
        type: reading.type,
        value: reading.value,
        unit: reading.unit,
        threshold,
        severity: rule.severity,
        message,
        timestamp: new Date(reading.timestamp),
        createdAt: new Date(),
        acknowledged: false,
        nodeId: reading.nodeId || null,
        qualityCode: reading.qualityCode || "Good",
        source: reading.source || "opcua",
      });
    }
  }

  return triggered;
}

module.exports = { evaluate };
