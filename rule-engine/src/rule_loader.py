import asyncio
import logging

from motor.motor_asyncio import AsyncIOMotorClient

logger = logging.getLogger("rule-engine")


class RuleLoader:
    def __init__(self, mongo_url: str, db_name: str):
        self.mongo_url = mongo_url
        self.db_name = db_name
        self.rules: list = []
        self.client = None
        self._watch_task = None

    async def init(self):
        self.client = AsyncIOMotorClient(self.mongo_url)
        db = self.client[self.db_name]
        self.rules_collection = db["rules"]
        self.alerts_collection = db["alerts"]

        # Create indexes
        await self.alerts_collection.create_index([("timestamp", -1)])
        await self.alerts_collection.create_index([("severity", 1), ("acknowledged", 1)])

        # Load initial rules
        await self.load_rules()

        # Watch for rule changes via Change Stream
        self._watch_task = asyncio.create_task(self._watch_changes())

        logger.info("Rule loader initialized (%d rules loaded)", len(self.rules))

    async def load_rules(self):
        cursor = self.rules_collection.find({"enabled": True})
        self.rules = await cursor.to_list(length=None)
        logger.info("Rules reloaded: %d active rules", len(self.rules))

    async def _watch_changes(self):
        try:
            async with self.rules_collection.watch() as stream:
                async for _ in stream:
                    logger.info("Rules collection changed — reloading...")
                    await self.load_rules()
        except Exception as e:
            logger.error("Change stream error: %s", e)

    def get_rules_for_sensor(self, sensor_type: str) -> list:
        return [r for r in self.rules if r.get("sensorType") == sensor_type]

    async def write_alert(self, alert: dict):
        await self.alerts_collection.insert_one(alert)

    async def close(self):
        if self._watch_task:
            self._watch_task.cancel()
        if self.client:
            self.client.close()
