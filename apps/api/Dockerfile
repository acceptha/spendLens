FROM ghcr.io/astral-sh/uv:0.5.0 AS uv

FROM python:3.12-slim AS base
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_CACHE=1
WORKDIR /app
COPY --from=uv /uv /usr/local/bin/uv

FROM base AS deps
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

FROM base AS runtime
# 루트가 아닌 전용 사용자로 실행 — 앱이 뚫려도 컨테이너 안에서의 권한을 줄인다.
RUN useradd --system --uid 10001 --no-create-home app
COPY --from=deps /app/.venv /app/.venv
ENV PATH="/app/.venv/bin:$PATH"
COPY app ./app
COPY migrations ./migrations
COPY seed ./seed
COPY alembic.ini ./alembic.ini
USER app
EXPOSE 8000
# 마이그레이션은 여기서 돌리지 않는다 — 실패하면 컨테이너가 재시작 루프에 빠진다.
# compose의 migrate 서비스(= `alembic upgrade head`)가 api 기동 전에 한 번 실행한다.
# --forwarded-allow-ips '*': api 포트는 외부에 노출되지 않고 Caddy만 접근한다.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
