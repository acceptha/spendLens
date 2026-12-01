# SpendLens — 기능 문서

> 광고 없는 개인 가계부. 카드/은행 명세서를 업로드하면 자동 분류·분석하고, Claude로 월간 인사이트를 만든다. 데이터는 본인 서버(Lightsail)에 저장.
>
> 최종 갱신: 2026-06 (W5까지 반영). 주차별 상세는 `docs/superpowers/specs/`·`docs/releases/`, 회고는 `docs/retros/` 참고.

---

## 1. 개요

| 항목 | 내용 |
|---|---|
| 형태 | 모노레포 — `apps/api`(FastAPI 백엔드), `apps/web`(React+Vite 프론트) |
| 핵심 흐름 | 회원가입 → 카드/은행 명세서(XLSX) 업로드 → 자동 파싱·분류 → 거래 조회/수정 → 대시보드 분석 → 월간 LLM 인사이트 |
| 사용자 모드 | 본인 모드(로그인) + 게스트 데모(`/guest`, 로그인 없이 시드 데이터 열람) |
| 호스팅 | 웹=Vercel, API=AWS Lightsail(Docker Compose + Caddy + Let's Encrypt), DB=PostgreSQL, 캐시/예산=Redis |
| 도메인 | 임시: `spend-lens-web-suim9770-5820s-projects.vercel.app`(웹) · 웹 `/api/*` → Vercel rewrite → `api-3-38-103-25.sslip.io`(API). 원 도메인 `suim-app.store`는 2026-10 만료 — 재등록 시 `apps/web/vercel.json` rewrite 목적지만 되돌리면 됨 |

---

## 2. 기술 스택 & 아키텍처

**백엔드** — Python 3.12 / FastAPI / Pydantic v2 / **asyncpg raw SQL**(ORM 미사용) / Alembic raw SQL 마이그레이션 / `uv` 패키지 매니저 / anthropic SDK(Claude Haiku) / Redis.

**프론트** — React 18 / TypeScript / Vite / Tailwind / @tremor/react(차트) / **@tanstack/react-query v5**(서버 상태) / zustand(인증 상태) / axios / react-router v6 / `pnpm`.

**모듈 구조 (수직 슬라이스)** — `apps/api/app/` 아래 도메인별 디렉토리:

| 모듈 | 역할 |
|---|---|
| `auth/` | 회원가입·로그인·JWT·refresh·로그아웃, 관리자 시드, rate limit |
| `transactions/` | 명세서 업로드, 거래 목록/필터/검색, 카테고리·essential 수정 |
| `parsers/` | 카드/은행 XLSX 파서 (registry 패턴, 라우트 없음) |
| `categorization/` | 룰북 + Claude Haiku LLM 분류, 월간 예산 가드, essential 매핑 |
| `dashboard/` | 집계 API (요약·카테고리·현금흐름·필수/비필수·Top 가맹점) |
| `insights/` | 월간 LLM 인사이트 생성 + DB 캐시 |
| `seed/` | 게스트 데모 데이터 |

원칙: DB는 `async with acquire() as conn`, 인증만 `Depends(current_user_id)`, 라우터에서 `HTTPException` 직접 raise(에러 코드 `UPPER_SNAKE_CASE`).

---

## 3. 기능

### 3.1 인증 / 계정
- **회원가입** — 이메일+비밀번호(8자 이상, 영문+숫자). 가입 즉시 자동 로그인. 약한 비밀번호·중복 이메일·요청 과다(rate limit) 검증.
- **로그인 / 로그아웃** — 비밀번호 검증(argon2). access token(메모리) + refresh token(httpOnly 쿠키).
- **토큰 갱신** — `/auth/refresh`. 401 시 자동 재발급 인터셉터 + **앱 부팅 시 선제 재수화**(새로고침해도 세션 유지, W5 후속).
- 관리자 계정은 기동 시 환경변수로 시드.

### 3.2 명세서 업로드 & 파싱
- `.xlsx`·`.xls` 드래그앤드롭/클릭 업로드 (레거시 `.xls`는 서버에서 메모리상 `.xlsx`로 변환 후 같은 파서 사용 — `parsers/xls.py`, 같은 명세서를 두 형식으로 올려도 dedup). dedup 해시로 중복 거래 자동 스킵(업로드 N건/중복 M건 표시).
- **지원 파서** (registry 패턴): 삼성카드, 우리카드, 하나은행(통장). 카드번호는 `****-1234` 마스킹. 취소 행은 음수 금액 + `[취소]` 표시로 저장되고 모든 지출 집계에서 원거래와 상계된다(수입으로 세지 않음).
- 파서는 `ParseError(code, **details)` 커스텀 예외 → 라우터에서 `HTTPException` 변환.

### 3.3 카테고리 자동 분류
- **수정 학습**: 사용자가 직접 고친 카테고리는 같은 정규화 가맹점(브랜드)의 다음 업로드에 자동 분류로 적용(가장 최근 수정 우선, 사용자별). 룰북/LLM보다 먼저 — `categorization/service.learned_categories`.
- **2단계**: 룰북(가맹점명 규칙) 우선 → 미매칭만 **Claude Haiku LLM** 분류.
- 카테고리 19종(housing, utilities, telecom, groceries, health, insurance, transport, lunch, dinner, savings, income, transfer, coffee, snack_late, subscription, entertainment, shopping, etc, unknown).
- **월간 LLM 예산 가드** — Redis 버킷에 비용 누적, 한도 초과 시 LLM 호출 차단(분류·인사이트 공유).
- 사용자가 거래별 카테고리를 직접 오버라이드 가능. `effective_category = COALESCE(user_override, auto_category)` 단일 진실 출처.
- **가맹점 정규화**(`categorization/merchant.py`): 별칭 테이블(주요 체인 정식명) + 휴리스틱(끝의 지점 토큰 제거)으로 "씨유(CU) 구로JNK점"→`CU`처럼 브랜드 단위로 묶는다. 업로드 시 `merchant_normalized`에 저장하고, Top 가맹점 그룹핑과 LLM 캐시 키(브랜치 통일 → hit↑)에 사용. 룰북은 raw 매칭 유지.

### 3.4 거래 조회 / 관리
- 목록: 월 필터, 카테고리 다중 필터, 가맹점 검색(300ms 디바운스), 페이지네이션.
- 인라인 수정: 카테고리 칩 드롭다운, **필수/비필수 3-state 토글**(자동/필수/비필수).
- 낙관적 갱신(즉시 반영 → 실패 시 롤백) + 동시 토글 경합 가드.
- **같은 가맹점 일괄 변경**: 카테고리를 고치면 같은 브랜드의 다른 거래 N건(직접 고친 것·이미 같은 것 제외)을 "모두 변경"할지 배너로 제안. 일괄 변경도 사용자 수정으로 기록돼 업로드 학습에 이어진다.
- **직접 입력**: 현금 등 명세서에 없는 지출·수입을 폼으로 추가(`source_type=manual`, "직접 입력" 배지). 카테고리 생략 시 지출은 업로드와 같은 자동 분류, 수입은 income. 중복 검사 없음(같은 내용 두 번도 각각 기록). 수정은 삭제 후 재입력.
- **거래 삭제**: 행의 "삭제" → 확인 후 즉시 목록에서 제거(실패 시 복원), 월 목록·대시보드·인사이트 캐시 무효화.

### 3.5 대시보드 분석
- **요약 지표**: 지출 총액, 전월 대비 증감률, 수입 총액(이체 제외), 순저축, 저축률.
- **현금흐름 추세**: 월별 지출 vs 수입(최근 N개월).
- **카테고리별 지출 도넛**, **필수 vs 비필수 도넛**, **Top 5 가맹점**.
- 월 선택 시 이전 데이터 유지(`keepPreviousData`)로 깜빡임 없음, 빈 상태 메시지.

### 3.6 월간 LLM 인사이트
- "인사이트 생성" → 집계 수치를 Claude Haiku에 전달 → 구조화 하이라이트(top_growth / anomaly / saving_tip) 생성.
- 온디맨드 생성 후 `monthly_insights` 테이블에 캐시("다시 생성"은 캐시 무시 강제 재생성).
- **LLM/룰 자동 폴백**: `ANTHROPIC_API_KEY`가 설정돼 있으면 Claude Haiku로 생성(분류와 동일 예산 버킷 공유, 초과 시 503). **키가 없거나(placeholder) LLM 호출이 실패하면(무효 키·네트워크·파싱 등) 집계 기반 룰 생성기**(`insights/rules.py`)로 동일 형태 인사이트를 만든다 — 어떤 상황에서도 인사이트는 생성됨, 룰 경로는 비용 0.

### 3.8 월 예산 (W7)
- **총 지출 한도 + 카테고리별 한도**를 정하면 매달 반복 적용. 카테고리의 **첫 예산은 가장 오래된 거래 월부터** 소급 적용(명세서는 월이 지난 뒤 올리므로), 이후 변경은 **이번 달(KST)부터** 적용되고 지난달은 당시 예산 그대로(`budgets.effective_from` 행, 금액 NULL = 해제).
- 사용액은 저장하지 않고 조회 시 집계 — 대시보드와 같은 규칙(출금, effective_category, 이체·저축 제외). 수입·이체·저축은 예산 대상 아님.
- 진행률 + **월말 예상**(이번 달만: 사용액 ÷ 경과일 × 월 일수) + 상태: `over`(100% 이상) / `warn`(80% 이상 또는 예상 초과) / `ok`.
- `/budget` 탭에서 설정·편집·추가(지난달은 읽기 전용), 대시보드 카드에 총액 진행률과 주의/초과 카테고리 최대 3개. 거래 업로드·삭제·수정 시 자동 갱신.

### 3.9 월 결산 (W8)
- `/report` — 닫힌 달 돌아보기. 기본 월은 이번 달(KST) 이전 중 거래가 있는 최근 달(명세서는 월이 지난 뒤 올라오므로).
- 요약(지출·전월 대비·수입·순저축·저축률), 예산 성적표(N개 중 K개 지킴 + 초과 항목), 전월 대비 늘어난/줄어든 카테고리 각 3개, Top 5 카테고리(비중), 이달의 인사이트.
- 인사이트는 저장된 것이 있으면 함께 표시하고, 없으면 "인사이트 생성" 버튼으로 만든다(결산 조회 GET은 읽기 전용 — 생성은 `POST /insights/generate`). 거래 변경 시 트리거로 무효화.
- 수치는 대시보드·예산 서비스를 그대로 재사용(`app/reports/`가 조합).

### 3.7 게스트 데모
- `/guest` — 로그인 없이 시드 사용자(김지철)의 한 달 거래로 분류·라벨을 미리 체험.

---

## 4. API 레퍼런스

베이스: 웹 같은 출처 `/api` (Vercel rewrite → `https://api-3-38-103-25.sslip.io`) · 인증 헤더: `Authorization: Bearer <access_token>` (게스트/인증 제외 모든 경로).

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| GET | `/healthz` | 헬스체크 `{"status":"ok"}` — DB·Redis까지 확인, 실패 시 503 | — |
| POST | `/auth/signup` | 회원가입 + 자동 로그인 | — |
| POST | `/auth/login` | 로그인 | — |
| POST | `/auth/refresh` | access token 재발급(refresh 쿠키) | 쿠키 |
| POST | `/auth/logout` | 로그아웃(쿠키 무효화) | ✓ |
| GET | `/seed/transactions` | 게스트 데모 거래 | — |
| POST | `/transactions/upload` | 명세서 XLSX 업로드 → `{uploaded, skipped}` | ✓ |
| GET | `/transactions` | 거래 목록(month/category/search/limit/offset), `source_type` 포함 | ✓ |
| POST | `/transactions` | 직접 입력 `{kind: expense\|income, txn_date, amount, merchant, category?}` → 201 거래. 미래 날짜 400 `FUTURE_DATE` | ✓ |
| GET | `/transactions/months` | 거래 있는 월 목록(DESC) | ✓ |
| PATCH | `/transactions/{id}` | 카테고리 오버라이드 → `{same_merchant_pending, merchant}` | ✓ |
| POST | `/transactions/{id}/apply-to-merchant` | 같은 정규화 가맹점의 다른 거래(직접 수정 제외)에 카테고리 일괄 적용 → `{updated}` | ✓ |
| PATCH | `/transactions/{id}/essential` | 필수/비필수 3-state 토글 | ✓ |
| DELETE | `/transactions/{id}` | 거래 삭제(본인 것만, 하드 삭제 — 같은 명세서 재업로드 시 다시 들어옴) | ✓ |
| GET | `/dashboard/summary` | 요약 지표(지출/수입/순저축/저축률) | ✓ |
| GET | `/dashboard/by-category` | 카테고리별 지출 | ✓ |
| GET | `/dashboard/cashflow-by-month` | 월별 지출 vs 수입(`last_n`) | ✓ |
| GET | `/dashboard/by-essential` | 필수/비필수 집계 | ✓ |
| GET | `/dashboard/top-merchants` | Top 가맹점(`limit`) | ✓ |
| GET | `/budgets/status?month=YYYY-MM` | 월 예산 현황(예산·사용액·비율·월말 예상·상태) | ✓ |
| PUT | `/budgets` | 예산 설정 `{category, amount}`(이번 달부터, null=해제, `_total`=총액) | ✓ |
| GET | `/reports/monthly?month=YYYY-MM` | 월 결산(month 생략 시 기본 월). 요약·Top5·전월 대비 변화·예산 성적표·저장된 인사이트(없으면 null) | ✓ |
| GET | `/insights?month=YYYY-MM` | 캐시된 월간 인사이트(없으면 null) | ✓ |
| POST | `/insights/generate` | 인사이트 생성/재생성(`?force`, body `{month}`) | ✓ |

주요 에러 코드: `INVALID_CREDENTIALS`, `WEAK_PASSWORD`, `EMAIL_ALREADY_EXISTS`, `TOO_MANY_REQUESTS`, `INVALID_FILE_TYPE`, `NOT_FOUND`, `INVALID_MONTH_FORMAT`, `INVALID_LAST_N`, `INVALID_CATEGORY`, `BUDGET_EXCEEDED`(503), `INSIGHT_GENERATION_FAILED`(502).

---

## 5. 프론트엔드 (페이지 / 라우트)

| 경로 | 페이지 | 비고 |
|---|---|---|
| `/` | 랜딩 | Guest Demo / 로그인 진입 |
| `/guest` | 게스트 데모 | 로그인 없이 시드 거래 열람 |
| `/login`, `/signup` | 인증 | |
| `/app` | 내 거래 | 업로드 + 필터바(월/검색/카테고리) + 거래 리스트(카테고리·essential 토글) |
| `/report` | 결산 | 닫힌 달 요약·예산 성적표·전월 대비 변화·Top 5·인사이트 |
| `/budget` | 예산 | 총액·카테고리별 월 예산 설정, 진행률·월말 예상·주의/초과 |
| `/dashboard` | 대시보드 | 월간 인사이트 + 지표 + 현금흐름·카테고리·필수/비필수 차트 + Top 가맹점 |

`/app`·`/dashboard`는 `ProtectedRoute`로 보호(부팅 시 토큰 재수화 후 판정). 서버 상태는 전부 TanStack Query(`lib/queries.ts`의 쿼리 키 팩토리 + useQuery/useMutation 훅)로 관리.

**PWA(설치형)**: `vite-plugin-pwa`(Workbox)로 매니페스트 + 서비스워커(앱 셸 프리캐시, `autoUpdate`) 생성. 홈 화면 추가·standalone 실행·앱 셸 오프라인 로드 지원(데이터는 온라인 필요). 아이콘/파비콘 `public/`. 웹 푸시·런타임 데이터 캐싱은 비목표.

---

## 6. 주차별 변천 (sub-projects)

| 주차 | 테마 | 핵심 |
|---|---|---|
| **W1** | 스켈레톤 + 삼성카드 파서 | 모노레포·배포 파이프라인, 업로드/거래, 첫 배포 |
| **W2** | 다중 사용자 + LLM 분류 | 회원가입, Claude Haiku 분류, Redis 예산, 우리/하나 파서 |
| **W3** | 본인 모드 UI | 필터/검색/인라인 오버라이드, Tremor 대시보드 4위젯, 카테고리 14→19, 통장 룰북 |
| **W4** | 분석 고도화 | 월간 LLM 인사이트(+캐시), 입금/소득 분석, 필수/비필수 토글, B+ 대시보드 |
| **W5** | 프론트 UX | TanStack Query 전면 전환(캐시·낙관적 갱신·debounce), 부팅 시 인증 재수화 |

---

## 7. 운영 / 배포

- **웹**: main 푸시 시 Vercel 자동 배포.
- **API**: `apps/api/**` 변경 푸시 시 GitHub Actions(`Deploy API`) → GHCR 이미지 빌드 → Lightsail에서 `docker compose pull && up -d`. 컨테이너 기동 시 `alembic upgrade head` 자동 적용.
- **CI**: 모든 push/PR에서 web(build+test) + api(ruff+pytest) 실행.
- **환경변수(API)**: `DATABASE_URL`, `JWT_SECRET`, `WEB_ORIGIN`, `REDIS_URL`, `ADMIN_EMAIL`/`ADMIN_PASSWORD_HASH`, **`ANTHROPIC_API_KEY`**, `ANTHROPIC_MONTHLY_BUDGET_USD`. 운영은 Lightsail `/opt/spendlens/.env`.

---

## 8. 알려진 한계 / 후속

- **`ANTHROPIC_API_KEY` 없이도 핵심은 동작**: 인사이트는 룰 기반 폴백, 분류는 룰북으로 처리. 키를 설정하면 LLM 인사이트(더 풍부) + unknown 가맹점 LLM 분류가 추가로 켜짐. `settings.llm_enabled`(placeholder 키가 아니면 True)로 분기.
- **모든 "지출" 집계는 소비 기준** — `transfer`(이체)·`savings`(저축)를 일관되게 제외한다(`NON_SPENDING_CATEGORIES`): 지출 총액/전월/건수(summary), 카테고리 도넛(by_category), 현금흐름 지출(cashflow expense), Top 가맹점(top_merchants), 필수/비필수(by_essential). effective_category 기준이라 이체를 실제 지출 카테고리로 재분류하면 자동 포함. (이체는 저축성·지출성이 섞여 라벨 없이는 성격 불명, 저축은 비소비.)
- 웹 번들: 라우트 코드 스플리팅 적용 — 초기 번들 gzip ~83KB, 대시보드의 Tremor+recharts(gzip ~231KB)는 `/dashboard` 방문 시 지연 로딩. (대시보드 청크 자체는 여전히 큼 — 추가로 recharts/tremor 분리 여지 있음.)
- 미구현(carry-over): 추가 카드사 파서(현대/신한/국민 등), 가맹점 정규화, 사용자별 분류 학습, 비밀번호 재설정/이메일 인증(SMTP), PWA/모바일 푸시. 상세 `docs/retros/w3.md`.
