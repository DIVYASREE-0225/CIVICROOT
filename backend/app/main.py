from contextlib import asynccontextmanager
import sys
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.api.routes import router
from app.core.config import settings
from app.core.logging import logger
from app.database.relate_adapter import adapter
from scripts.seed_data import seed_database


@asynccontextmanager
async def lifespan(_: FastAPI):
    adapter.connect()
    adapter.initialize_schema()
    seed_database(force_reset=False)
    yield
    adapter.close()


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="CIVICROOT Civic Intelligence & Root-Cause Discovery API backed by Neo4j Relate",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error", "error": str(exc)},
    )


app.include_router(router)
