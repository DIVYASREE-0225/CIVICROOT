import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[3]
load_dotenv(ROOT_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    app_name: str = "CIVICROOT API"
    api_prefix: str = "/api/v1"
    relate_db_path: str = os.getenv(
        "RELATE_DB_PATH", str(ROOT_DIR / "backend" / "data" / "civicroot.rl")
    )
    nearby_radius_meters: float = float(os.getenv("NEARBY_RADIUS_METERS", "650"))
    enable_optional_llm: bool = (
        os.getenv("ENABLE_OPTIONAL_LLM", "false").lower() == "true"
    )
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    log_level: str = os.getenv("CIVICROOT_LOG_LEVEL", "INFO")
    cors_origins: tuple[str, ...] = (
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "*",
    )


settings = Settings()
