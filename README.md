# spendLens

> 광고 없는 가계부 · AI 코칭 · 데이터는 내 서버

## Status
**W8 complete + 후속 개선** — 월 결산 리포트, 현금 거래 직접 입력(W8) 이후: 달력 보기, 결제수단(카드별·현금·이체) 구분, 사용자 추가 카테고리, 카테고리별 지출 추이, 월별 표 형태의 거래내역. (W7: 월 예산 + 초과 경고 · 수정 학습 기반 자동 분류 · 레거시 `.xls` 지원 / W6: 가맹점 정규화 · 설치형 PWA · 거래 삭제 · 일일 DB 백업 / W5: TanStack Query 전면 전환 / W4: 월간 LLM 인사이트 + 룰 기반 폴백 / W3: Tremor 대시보드 · 카테고리 19종 · 통장 룰북)

> 전체 기능 · 아키텍처 · API 레퍼런스는 **[`docs/FEATURES.md`](docs/FEATURES.md)** 참고.

Live:
> `suim-app.store` 도메인 만료(2026-10)로 임시 주소 운영 중. 웹은 Vercel 기본 주소, API는 웹의 `/api/*` 프록시(→ `api-3-38-103-25.sslip.io`)로 접근.

- **Web:** https://spend-lens-web-suim9770-5820s-projects.vercel.app
- **Signup:** https://spend-lens-web-suim9770-5820s-projects.vercel.app/signup
- **App (login required):** https://spend-lens-web-suim9770-5820s-projects.vercel.app/app
- **Dashboard (login required):** https://spend-lens-web-suim9770-5820s-projects.vercel.app/dashboard
- **Guest demo:** https://spend-lens-web-suim9770-5820s-projects.vercel.app/guest
- **API healthz:** https://spend-lens-web-suim9770-5820s-projects.vercel.app/api/healthz

## Tech Stack
- Frontend: React + Vite + TypeScript + Tailwind + Zustand + **TanStack Query** (서버 상태) + **Tremor** (대시보드 차트)
- Backend: FastAPI + openpyxl + asyncpg + Alembic
- Cache / Rate limit: Redis 7 (Lightsail Docker)
- AI: Claude Haiku 4.5 (카테고리 분류 + 월간 인사이트, 월 예산 cap). 키 없거나 호출 실패 시 룰 기반 인사이트로 폴백.
- Deploy: Vercel + AWS Lightsail (Docker Compose + Caddy + PostgreSQL + Redis) + GitHub Actions

## 지원 명세서 포맷
- **삼성카드** XLSX (`■ 국내이용내역` 시트)
- **우리카드** XLSX — `이용대금명세서 상세 내역`, `이용내역 조회`(국내·해외)
- **하나은행 통장** XLSX (`거래내역조회` — 출금/입금 양쪽, 적요 기반 자동 분류)

`.xls` (구버전 Excel binary)도 그대로 업로드 가능 — 서버가 메모리상에서 `.xlsx`로 변환한 뒤 같은 파서를 사용 (`parsers/xls.py`).

같은 기간을 우리카드 이용대금명세서와 이용내역 두 형식으로 모두 올리면 중복 집계된다(명세서에 승인번호가 없어 서로 대조할 수 없음).

## 카테고리 분류 (기본 20개 + 사용자 추가)
- **고정비**: housing(주거 — 월세·공과금·관리비) · telecom(통신) · insurance(보험) · subscription(구독) · savings(저축)
- **변동비**: food(식비) · snack(간식 — 카페·야식 포함) · groceries · transport · health · entertainment · shopping · sent(보낸 돈) · unknown
- **수입**: salary(월급) · allowance(용돈) · side_income(부수입) · received(받은 돈)
- **합계 제외**: card_payment(카드대금) · own_transfer(내 계좌 이체) — 두 번 집계되는 돈이라 지출·수입 합계에 넣지 않는다

고정비/변동비는 카테고리가 정한다(거래마다 따로 지정하지 않음). 사용자가 추가한 카테고리는 만들 때 고정비/변동비를 고르고(기본 변동비) 나중에 바꿀 수 있다. 대시보드는 지출을 고정비·변동비로 먼저 나누고 그 안에서 카테고리별로 보여주며, 거래내역은 거래마다 고정비/변동비를 표시한다.

분류 흐름: 수정 학습(같은 가맹점에 사용자가 고친 카테고리) → 룰북 정규식 → Redis 캐시 → Claude Haiku LLM → "unknown". 사용자가 거래의 카테고리 칩을 클릭해 직접 수정하면 `user_category_override`로 영구 저장 (재업로드해도 보존).

사용자는 자기만의 카테고리(예: "반려동물")를 추가할 수 있다. 자동 분류는 기본 20개로만 하고, 추가 카테고리는 거래에서 직접 지정한다(지정하면 같은 가맹점의 다음 업로드에 이어짐).

## Repo Layout
```
apps/web        — React frontend (Vercel)
apps/api        — FastAPI backend (Lightsail), categorization + dashboard 모듈 포함
infra/          — Caddyfile, docker-compose, bootstrap, deployment notes
scripts/        — 운영 도우미 스크립트
docs/           — 설계/계획/회고 문서
```

## 카드 내역 자동 가져오기 (선택)

엑셀을 올리는 대신 카드사를 연결해 승인내역을 받아 올 수 있다. 조회 업체 [CODEF](https://codef.io)가 카드사에 대신 로그인해 내역을 가져다주는 방식이고, **키가 없으면 이 기능은 화면에서 숨겨진다**(엑셀 업로드는 그대로).

- 지원: 삼성카드 · 우리카드 · NH농협카드 (카드사 홈페이지 아이디·비밀번호 로그인)
- 설정: codef.io에 가입해 키를 발급받고 API 환경변수에 넣는다.
  ```
  CODEF_CLIENT_ID=...
  CODEF_CLIENT_SECRET=...
  CODEF_PUBLIC_KEY=...                 # 키 관리 화면의 publicKey 한 줄
  # CODEF_API_BASE=https://api.codef.io   # 정식 키일 때. 기본값은 데모(https://development.codef.io)
  ```
  데모 키는 실제 카드사에 접속하지만 하루 호출 수 제한이 있다(개인이 하루 몇 번 가져오는 데는 충분). 샌드박스 키는 가짜 고정 응답만 준다.
- 카드사 비밀번호는 이 서버에 저장하지 않는다. CODEF 공개키로 암호화해 CODEF에만 보내고, DB에는 CODEF가 돌려준 `connectedId`만 둔다. 다만 로그인 정보를 제3자(CODEF)에 맡기는 방식이라는 점은 알고 쓴다.
- **연결은 6시간만 유지된다.** 그동안은 로그인 정보를 다시 넣지 않고 "지금 가져오기"를 쓸 수 있고, 6시간이 지나면 서버가 CODEF에 등록된 로그인을 지운다(5분마다 확인). 그 뒤에는 다시 연결해야 한다. 이미 가져온 거래는 남는다.
- 카드사가 로그인 정보를 거절하면 연결 화면이 연속으로 몇 번 거절됐는지 보여준다(카드사는 보통 5번 틀리면 계정을 잠근다).
- 연결하면 최근 90일을 가져오고, 이후 "지금 가져오기"를 누를 때마다 지난번 끝에서 30일을 겹쳐 새 내역만 더한다(그 사이 취소된 거래를 잡기 위해서다). 같은 카드사의 엑셀로 이미 올린 거래(날짜·금액이 같은 건)는 건너뛴다. **반대 순서(먼저 가져온 뒤 같은 기간 엑셀을 올림)는 걸러지지 않아 중복된다.**

## Deployment
- W1 infra setup: [`infra/W1-DEPLOYMENT-SETUP.md`](infra/W1-DEPLOYMENT-SETUP.md)
- W2 운영 배포 메모 (Redis + Anthropic ENV): [`infra/W2-DEPLOYMENT-NOTES.md`](infra/W2-DEPLOYMENT-NOTES.md)
- W3 인프라 변경 없음 (마이그레이션 0003은 자동 적용, `@tremor/react`는 frontend만)
- Lightsail step-by-step (AL2023): [`infra/lightsail-al2023-setup.md`](infra/lightsail-al2023-setup.md)

## Local Dev
```
docker compose -f infra/docker-compose.yml up -d redis
cd apps/api && uv run alembic upgrade head && uv run uvicorn app.main:app --reload
pnpm -C apps/web dev
```

## Spec & Plan
- W1 spec/plan: `docs/superpowers/specs/2026-04-29-w1-skeleton-and-samsung-xlsx-parser-design.md`, `plans/2026-04-30-w1-skeleton-and-samsung-xlsx-parser.md`
- W2 spec/plan: `docs/superpowers/specs/2026-05-13-w2-multi-user-llm-categorization-design.md`, `plans/2026-05-13-w2-multi-user-llm-categorization.md`
- W3 spec/plan: `docs/superpowers/specs/2026-05-20-w3-personal-mode-ui-design.md`, `plans/2026-05-20-w3-personal-mode-ui.md`
- W4 spec/plan: `docs/superpowers/specs/2026-06-10-w4-analytics-enhancement-design.md`, `plans/2026-06-10-w4-analytics-enhancement.md`
- W5 spec/plan: `docs/superpowers/specs/2026-06-12-w5-tanstack-query-migration-design-v2.md`, `plans/2026-06-12-w5-tanstack-query-migration.md`
