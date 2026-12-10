# Infra

## Local Dev

옵션 A: 로컬 머신에 PostgreSQL 직접 설치 (권장):
```bash
# 1회: spendlens, spendlens_test DB 생성
# psql -U postgres -c "CREATE DATABASE spendlens;"
# psql -U postgres -c "CREATE DATABASE spendlens_test;"
cd apps/api && uv sync && uv run alembic upgrade head && uv run uvicorn app.main:app --reload
cd apps/web && pnpm dev
```

옵션 B: Docker로 테스트 DB만 (5433 포트):
```bash
cd infra && docker compose up -d postgres-test
# tests/.env.test의 DATABASE_URL을 localhost:5433/spendlens_test로 임시 수정
cd apps/api && DATABASE_URL=postgresql://postgres:postgres@localhost:5433/spendlens_test uv run alembic upgrade head
cd apps/api && uv run pytest -v
```

## Production (Lightsail)

운영은 Lightsail Ubuntu 22.04 인스턴스 1대에 docker compose로 postgres + api + caddy를 함께 띄움.

### Initial provisioning (once per instance)
1. SSH into Lightsail instance
2. Run bootstrap (download then exec, or scp first):
```bash
bash <(curl -sSL https://raw.githubusercontent.com/acceptha/spendLens/main/infra/lightsail-bootstrap.sh)
```
3. scp `Caddyfile` and `docker-compose.prod.yml` to `/opt/spendlens/`
4. Create `/opt/spendlens/.env` (chmod 600) with:
```
DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@postgres:5432/spendlens
POSTGRES_PASSWORD=<강력한 랜덤 32자 이상>
ADMIN_EMAIL=<your email>
ADMIN_PASSWORD_HASH=<scripts/hash_password.py 실행 결과>
JWT_SECRET=<openssl rand -hex 32>
WEB_ORIGIN=https://spendlens.suim-app.store   # 현재 웹은 같은 출처 /api 프록시라 CORS 미사용
GHCR_USER=<github username/org>
```
5. `docker login ghcr.io` (use GHCR_TOKEN PAT)
6. Export env vars + `up -d`:
```bash
cd /opt/spendlens
export $(grep -v '^#' .env | xargs)
docker compose -f docker-compose.prod.yml up -d
```

스키마는 `migrate` 서비스(`alembic upgrade head`)가 `api` 기동 전에 한 번 적용한다 — `up -d`만 해도 `api`가 `migrate` 성공을 기다린다. `api` 컨테이너 자체는 마이그레이션을 돌리지 않는다(실패 시 재시작 루프 방지). `postgres` 컨테이너의 named volume `postgres_data`로 데이터 영구화.

### Ongoing deploy
- main push → GitHub Actions(`deploy-api.yml`): **CI 통과 후** build → GHCR push(`latest` + 커밋 SHA) → ssh 배포.
- 배포 순서: `pull api` → `run --rm migrate`(실패하면 중단, 기존 api는 계속 서비스) → `up -d` → 헬스 게이트.
- **헬스 게이트**: `api` 컨테이너 healthcheck(`/healthz` — DB·Redis까지 확인)가 90초 안에 healthy가 아니면 직전 SHA 이미지로 되돌리고 워크플로가 실패한다. 직전 SHA는 `/opt/spendlens/.api_tag`에 기록된다.
- **수동 롤백**: `cd /opt/spendlens && export GHCR_USER=<owner> API_TAG=<이전 커밋 SHA> && docker compose -f docker-compose.prod.yml up -d api`
  - 스키마는 되돌리지 않는다. 마이그레이션은 직전 버전 코드가 그대로 돌 수 있게(컬럼 추가 위주로) 작성한다.

### 운영 데이터 정리 (계정 삭제)
마이그레이션에 넣지 않는다 — 스키마 이력에 영구히 남는다. 전용 스크립트를 쓴다(기본은 확인만, `--yes`가 있어야 삭제):
```bash
cd /opt/spendlens
docker compose -f docker-compose.prod.yml exec api python -m app.ops.delete_user someone@example.com
docker compose -f docker-compose.prod.yml exec api python -m app.ops.delete_user someone@example.com --yes
```
카드사를 연결한 계정은 조회 업체(CODEF)에 등록된 카드사 로그인을 먼저 지운다. 업체가 거절하면 계정도 지우지 않으니 다시 실행한다. 업체 키가 없는 서버이거나 계속 거절될 때만 `--keep-provider-logins`를 붙인다(로그인이 업체에 남는다).

### Backup
- **자동 백업**: `backup` 서비스가 기동 시 1회 + 이후 24시간마다 `pg_dump | gzip` → named volume `postgres_backups`(`/backups/spendlens-<UTC시각>.sql.gz`), 14일 지난 파일 자동 삭제. 배포 로그(Deploy API → SSH deploy 단계)에 최근 백업 3개가 찍힌다.
- 목록: `docker compose -f docker-compose.prod.yml exec backup ls -lh /backups`
- 수동 백업: `docker compose -f docker-compose.prod.yml exec postgres pg_dump -U postgres spendlens > backup.sql`
- **복구** (api 중지 후):
  ```bash
  cd /opt/spendlens
  docker compose -f docker-compose.prod.yml stop api
  docker compose -f docker-compose.prod.yml exec -T postgres psql -U postgres -c "DROP DATABASE spendlens WITH (FORCE)" -c "CREATE DATABASE spendlens"
  docker compose -f docker-compose.prod.yml exec -T backup sh -c 'gunzip -c /backups/<파일>.sql.gz'     | docker compose -f docker-compose.prod.yml exec -T postgres psql -U postgres -d spendlens
  docker compose -f docker-compose.prod.yml start api
  ```
- **오프사이트 백업**: 위 볼륨은 DB와 같은 인스턴스에 있어 인스턴스를 잃으면 함께 잃는다. `/opt/spendlens/.env`에 아래를 넣으면 `backup` 서비스가 매일 덤프를 버킷에도 올린다(로그에 `offsite ok: ...`). 비워 두면 `offsite backup not configured` 경고만 남는다.
  ```
  BACKUP_S3_URI=s3://<버킷>/spendlens
  AWS_ACCESS_KEY_ID=...
  AWS_SECRET_ACCESS_KEY=...
  AWS_DEFAULT_REGION=ap-northeast-2
  ```
  키는 그 버킷에 `s3:PutObject`만 가능한 전용 IAM 사용자로 만든다. 보관 기간은 버킷 수명 주기 규칙으로 건다.
- **복구 리허설**: 백업은 복구해 본 적이 있어야 백업이다. 분기에 한 번 최신 덤프를 로컬 Postgres에 부어 행 수를 확인한다:
  `gunzip -c <파일>.sql.gz | psql -U postgres -d spendlens_restore_check`

### Troubleshooting
- API 로그: `docker compose -f /opt/spendlens/docker-compose.prod.yml logs -f api`
- Caddy 로그: `docker compose -f /opt/spendlens/docker-compose.prod.yml logs -f caddy`
- DB 로그: `docker compose -f /opt/spendlens/docker-compose.prod.yml logs -f postgres`
- TLS 발급 실패 시 80/443 방화벽 + DNS 전파 확인
- 메모리 부족 시 (1GB 인스턴스): swap 1GB 추가 권장 (`sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`)
