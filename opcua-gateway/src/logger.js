'use strict';

const pino = require('pino');

const isPretty =
  process.env.LOG_PRETTY === 'true' || process.env.NODE_ENV === 'development';

const transport = isPretty
  ? pino.transport({ target: 'pino-pretty', options: { colorize: true, ignore: 'pid,hostname' } })
  : undefined;

const logger = pino(
  {
    level: process.env.LOG_LEVEL || 'info',
    base: { service: 'opcua-gateway' },
    formatters: {
      level(label) { return { level: label }; },
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: {
      err: pino.stdSerializers.err,
    },
  },
  transport
);

module.exports = logger;
