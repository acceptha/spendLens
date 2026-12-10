import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.auth.routes import router as auth_router
from app.auth.seed import ensure_admin_user
from app.budgets.routes import router as budgets_router
from app.categories.routes import router as categories_router
from app.connections import service as connections_service
from app.connections.routes import router as connections_router
from app.dashboard.routes import router as dashboard_router
from app.db import acquire, close_pool, init_pool
from app.insights.routes import router as insights_router
from app.redis_client import acquire_redis, close_redis, init_redis
from app.reports.routes import router as reports_router
from app.seed.routes import router as seed_router
from app.settings import settings
from app.transactions.routes import router as transactions_router

logging.basicConfig(level=settings.log_level)
logger = logging.getLogger("spendlens")

_MIN_JWT_SECRET_LEN = 32  # HS256 권장 최소(256비트)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if len(settings.jwt_secret) < _MIN_JWT_SECRET_LEN:
        # 기동을 막지는 않는다(운영 중인 시크릿이 짧으면 배포가 곧 장애가 된다) — 교체를 알린다.
        logger.warning(
            "JWT_SECRET is shorter than %d chars; rotate it (e.g. `openssl rand -hex 32`)",
            _MIN_JWT_SECRET_LEN,
        )
    await init_pool()
    await init_redis()
    async with acquire() as conn:
        await ensure_admin_user(conn)
    logger.info("startup complete; admin seeded; redis ready")
    # 유지 시간이 지난 카드사 연결을 끝내는 주기 작업.
    expiry = asyncio.create_task(connections_service.run_expiry_loop())
    yield
    expiry.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await expiry
    # 풀을 닫기 전에 — 진행 중인 카드 연결·가져오기가 잠금을 풀고 끝나게 한다.
    await connections_service.shutdown()
    await close_redis()
    await close_pool()
    logger.info("shutdown complete")


app = FastAPI(title="spendLens API", version="0.8.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.web_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(seed_router)
app.include_router(transactions_router)
app.include_router(dashboard_router)
app.include_router(insights_router)
app.include_router(budgets_router)
app.include_router(categories_router)
app.include_router(reports_router)
app.include_router(connections_router)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    """DB·Redis까지 확인한다 — 프로세스만 살아 있고 DB가 죽은 상태를 정상으로 보고하지 않게.

    배포 헬스 게이트(deploy-api.yml)와 uptime 워크플로가 이 응답을 본다.
    """
    try:
        async with acquire() as conn:
            await conn.fetchval("SELECT 1")
        async with acquire_redis() as r:
            await r.execute_command("PING")
    except Exception as exc:  # noqa: BLE001 — 어떤 의존성 실패든 503
        logger.error("healthz failed: %r", exc)
        raise HTTPException(status_code=503, detail="UNHEALTHY") from exc
    return {"status": "ok"}
