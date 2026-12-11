import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.logging import logger
from app.database.relate_adapter import adapter


def init_database() -> dict:
    adapter.connect()
    adapter.initialize_schema()
    health = adapter.health_check()
    logger.info("Database initialized: %s", health)
    return health


if __name__ == "__main__":
    info = init_database()
    print(info)
