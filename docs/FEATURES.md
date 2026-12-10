# SpendLens — 기능 문서

> 광고 없는 개인 가계부. 카드/은행 명세서를 업로드하면 자동 분류·분석하고, Claude로 월간 인사이트를 만든다. 데이터는 본인 서버(Lightsail)에 저장.
>
> 최종 갱신: 2026-12 (W8 + 이후 개선 #67~#79 반영). 주차별 상세는 `docs/superpowers/specs/`·`docs/releases/`, 회고는 `docs/retros/` 참고.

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
| `transactions/` | 명세서 업로드, 거래 목록/필터/검색, 직접 입력·삭제, 카테고리·결제수단 수정 |
| `parsers/` | 카드/은행 XLSX 파서 (registry 패턴, 라우트 없음) |
| `categorization/` | 룰북 + Claude Haiku LLM 분류, 월간 예산 가드, 고정비/변동비 매핑 |
| `categories/` | 사용자가 추가한 카테고리(추가·이름 변경·삭제) |
| `dashboard/` | 집계 API (요약·카테고리·일별·현금흐름·카테고리 추이·결제수단·고정비/변동비·Top 가맹점) |
| `budgets/` | 월 예산 설정·현황 |
| `reports/` | 월 결산(대시보드·예산·인사이트 조합) |
| `insights/` | 월간 LLM 인사이트 생성 + DB 캐시 |
| `seed/` | 게스트 데모 데이터 |
| `common/` | rate limit 등 공용 로직 (라우트 없음) |
| `ops/` | 운영 스크립트 (`python -m app.ops.delete_user`) |

원칙: DB는 `async with acquire() as conn`, 인증만 `Depends(current_user_id)`, 라우터에서 `HTTPException` 직접 raise(에러 코드 `UPPER_SNAKE_CASE`).

---

## 3. 기능

### 3.1 인증 / 계정
- **회원가입** — 이메일+비밀번호(8자 이상, 영문+숫자). 가입 즉시 자동 로그인. 약한 비밀번호·중복 이메일·요청 과다(rate limit) 검증.
- **로그인 / 로그아웃** — 비밀번호 검증(argon2). access token(메모리) + refresh token(httpOnly 쿠키).
- **토큰 갱신** — `/auth/refresh`. 401 시 자동 재발급 인터셉터 + **앱 부팅 시 선제 재수화**(새로고침해도 세션 유지, W5 후속).
- 관리자 계정은 기동 시 환경변수로 시드.

### 3.2 명세서 업로드 & 파싱
- 거래내역 제목 줄의 업로드 자리(점선 상자)를 누르거나, 파일을 화면 어디에든 끌어다 놓아 업로드. 거래가 하나도 없을 때는 목록 자리에 큰 업로드 상자가 나온다.
- `.xlsx`·`.xls` 지원 (레거시 `.xls`는 서버에서 메모리상 `.xlsx`로 변환 후 같은 파서 사용 — `parsers/xls.py`, 같은 명세서를 두 형식으로 올려도 dedup). dedup 해시로 중복 거래 자동 스킵(업로드 N건/중복 M건 표시).
- **지원 파서** (registry 패턴): 삼성카드, 우리카드(이용대금명세서 · 이용내역 조회 국내/해외), 하나은행(통장). 카드번호는 `****-1234` 마스킹. 취소 행은 음수 금액 + `[취소]` 표시로 저장되고 모든 지출 집계에서 원거래와 상계된다(수입으로 세지 않음).
- 파서는 `ParseError(code, **details)` 커스텀 예외 → 라우터에서 `HTTPException` 변환.

### 3.3 카테고리 자동 분류
- **수정 학습**: 사용자가 직접 고친 카테고리는 같은 정규화 가맹점(브랜드)의 다음 업로드에 자동 분류로 적용(가장 최근 수정 우선, 사용자별). 룰북/LLM보다 먼저 — `categorization/service.learned_categories`.
- **2단계**: 룰북(가맹점명 규칙) 우선 → 미매칭만 **Claude Haiku LLM** 분류.
- **추가 카테고리**: 사용자가 자기만의 카테고리를 만들 수 있다(이름 1~20자, 사용자당 30개, 기본 카테고리·내 다른 카테고리와 이름 중복 불가). 키는 서버가 만든 `custom:<12 hex>`이고 거래의 `category`/`user_category_override`에 그대로 들어가 집계 쿼리는 그대로다. 자동 분류는 기본 카테고리만 내고, 추가 카테고리는 지출 카테고리이고 고정비/변동비를 사용자가 고른다(기본 변동비). 삭제하면 그 카테고리의 거래는 자동 분류값(직접 입력하며 고른 거래는 미분류)으로 돌아가고 그 카테고리의 예산이 지워진다. 관리 화면은 거래내역의 카테고리 필터 → "카테고리 추가·관리" 팝업(변동비·고정비 두 칸, 칸 아래에서 추가, 카테고리별 거래 수). 거래의 카테고리 칩 목록 아래 "+ 새 카테고리"로 만들면 그 거래에 바로 지정된다. 칩·필터의 카테고리 목록은 지출 · 변동비 / 지출 · 고정비 / 수입 / 합계 제외로 묶여 나온다.
- **기본 카테고리 삭제**: 기본 카테고리도 사용자별로 삭제할 수 있다(`user_hidden_categories`). 미분류·받은 돈·카드대금·내 계좌 이체는 삭제할 수 없다. 수입 카테고리를 삭제하면 그 거래는 미분류가 아니라 받은 돈으로 간다. 삭제하면 고르는 목록(칩·필터·직접 입력·예산)에서 빠지고, 그 카테고리의 거래는 미분류로(직접 지정한 거래는 자동 분류값으로) 바뀌며 예산이 지워진다. 이후 업로드·직접 입력의 자동 분류가 그 카테고리를 내면 미분류로 저장한다. 관리 팝업의 "삭제한 기본 카테고리"에서 되살릴 수 있고, 이미 바뀐 거래는 돌아오지 않는다.
- **카테고리 고정 색**: 카테고리마다 색 하나(`apps/web/src/lib/categoryColors.ts`) — 칩·필터·도넛·추이 그래프가 같은 색을 쓴다. 추가 카테고리는 추가한 순서대로 배정.
- 기본 카테고리 20종, 큰 갈래는 수입 / 지출(고정비·변동비) / 합계 제외. 수입 4(salary 월급, allowance 용돈, side_income 부수입, received 받은 돈) · 고정비 5(housing, telecom, insurance, subscription, savings) · 변동비 9(food, snack, groceries, transport, health, entertainment, shopping, sent 보낸 돈, unknown) · 합계 제외 2(card_payment 카드대금, own_transfer 내 계좌 이체 — 두 번 집계되는 돈이라 지출·수입 합계에 넣지 않는다). 이체는 내용만으로 방향을 알 수 없어 금액 부호로 받은 돈/보낸 돈을 정한다. 고정비/변동비는 카테고리가 정한다: 기본 카테고리는 `categorization/cost_type.py`, 사용자 추가 카테고리는 `user_categories.cost_type`(만들 때 선택, 기본 변동비).
- **월간 LLM 예산 가드** — Redis 버킷에 비용 누적, 한도 초과 시 LLM 호출 차단(분류·인사이트 공유).
- 사용자가 거래별 카테고리를 직접 오버라이드 가능. `effective_category = COALESCE(user_override, auto_category)` 단일 진실 출처.
- **가맹점 정규화**(`categorization/merchant.py`): 별칭 테이블(주요 체인 정식명) + 휴리스틱(끝의 지점 토큰 제거)으로 "씨유(CU) 구로JNK점"→`CU`처럼 브랜드 단위로 묶는다. 업로드 시 `merchant_normalized`에 저장하고, Top 가맹점 그룹핑과 LLM 캐시 키(브랜치 통일 → hit↑)에 사용. 룰북은 raw 매칭 유지.

### 3.4 거래 조회 / 관리
- 목록: 달마다 **한 줄 머리글**(달 이름과 그 달 지출, 수입이 있으면 수입·합계 — 취소 상계, 카드대금·내 계좌 이체 제외, 서버 집계와 같은 기준)와 **날짜별 카드**. 날짜 카드에는 그날 수입·지출 합과 거래 목록이 있고, 거래마다 카테고리 아이콘·가맹점·부호 붙은 금액(나간 돈 `−`, 들어온 돈·환불 `+`), 아래 줄에 대분류·카테고리·결제수단·시각이 나온다. 200건씩 "더 보기".
- 필터 줄: `+ 직접 입력` │ 기간 · 결제수단 · 카테고리(다중) · 가맹점 검색(300ms 디바운스, 지우기 버튼). 고른 카테고리는 칩으로 보이고 하나씩 뺄 수 있으며 "전체 초기화"로 한 번에 지운다.
- 인라인 수정: 카테고리 칩 드롭다운, 결제수단 칩(3.11). 카테고리 위에 **대분류 표시**(수입 / 변동비 / 고정비 / 합계 제외 — 카테고리를 따라감).
- 낙관적 갱신(즉시 반영 → 실패 시 롤백) + 동시 토글 경합 가드.
- **같은 가맹점 일괄 변경**: 카테고리를 고치면 같은 브랜드의 다른 거래 N건(직접 고친 것·이미 같은 것 제외)을 "모두 변경"할지 배너로 제안. 일괄 변경도 사용자 수정으로 기록돼 업로드 학습에 이어진다.
- **직접 입력**: 현금 등 명세서에 없는 지출·수입을 폼으로 추가(`source_type=manual`, "직접 입력" 배지). 결제수단을 고를 수 있고 기본은 현금. 카테고리 생략 시 지출은 업로드와 같은 자동 분류, 수입은 income. 중복 검사 없음(같은 내용 두 번도 각각 기록). 수정은 삭제 후 재입력.
- **거래 삭제**: 행의 "삭제" → 확인 후 즉시 목록에서 제거(실패 시 복원), 월 목록·대시보드·인사이트 캐시 무효화.

### 3.5 대시보드 분석
- **요약 지표**: 지출 총액, 전월 대비 증감률, 수입 총액(이체 제외), 순저축, 저축률.
- **현금흐름 추세**: 월별 지출 vs 수입(최근 N개월).
- **카테고리별 지출 도넛**, **고정비 · 변동비**(합계·비중과 그 안의 카테고리별 지출), **Top 5 가맹점**.
- **카테고리별 추이**: 카테고리를 골라(기본 지출 상위 3개, 최대 6개) 최근 6개월 월별 지출을 선 그래프와 표로 본다. 창과 기준은 현금흐름과 같아 달마다 카테고리 합이 그 달 지출과 일치.
- **결제수단별 지출**: 카드별·현금·계좌이체 금액·비중·건수. 카드에 이름("생활비 카드")을 붙일 수 있다.
- 월 선택 시 이전 데이터 유지(`keepPreviousData`)로 깜빡임 없음, 빈 상태 메시지.

### 3.6 월간 LLM 인사이트
- "인사이트 생성" → 집계 수치를 Claude Haiku에 전달 → 구조화 하이라이트(top_growth / anomaly / saving_tip) 생성.
- 온디맨드 생성 후 `monthly_insights` 테이블에 캐시("다시 생성"은 캐시 무시 강제 재생성).
- **LLM/룰 자동 폴백**: `ANTHROPIC_API_KEY`가 설정돼 있으면 Claude Haiku로 생성(분류와 동일 예산 버킷 공유, 초과 시 503). **키가 없거나(placeholder) LLM 호출이 실패하면(무효 키·네트워크·파싱 등) 집계 기반 룰 생성기**(`insights/rules.py`)로 동일 형태 인사이트를 만든다 — 어떤 상황에서도 인사이트는 생성됨, 룰 경로는 비용 0.

### 3.8 월 예산 (W7)
- **총 지출 한도 + 카테고리별 한도**를 정하면 매달 반복 적용. 카테고리의 **첫 예산은 가장 오래된 거래 월부터** 소급 적용(명세서는 월이 지난 뒤 올리므로), 이후 변경은 **이번 달(KST)부터** 적용되고 지난달은 당시 예산 그대로(`budgets.effective_from` 행, 금액 NULL = 해제).
- 사용액은 저장하지 않고 조회 시 집계 — 대시보드와 같은 규칙(출금, effective_category, 카드대금·내 계좌 이체 제외). 수입과 합계 제외 카테고리는 예산 대상 아님.
- 진행률 + **월말 예상**(이번 달만: 사용액 ÷ 경과일 × 월 일수) + 상태: `over`(100% 이상) / `warn`(80% 이상 또는 예상 초과) / `ok`.
- `/budget` 탭에서 설정·편집·추가(지난달은 읽기 전용), 대시보드 카드에 총액 진행률과 주의/초과 카테고리 최대 3개. 거래 업로드·삭제·수정 시 자동 갱신.

### 3.9 월 결산 (W8)
- `/report` — 닫힌 달 돌아보기. 기본 월은 이번 달(KST) 이전 중 거래가 있는 최근 달(명세서는 월이 지난 뒤 올라오므로).
- 요약(지출·전월 대비·수입·순저축·저축률), 예산 성적표(N개 중 K개 지킴 + 초과 항목), 전월 대비 늘어난/줄어든 카테고리 각 3개, Top 5 카테고리(비중), 이달의 인사이트.
- 인사이트는 저장된 것이 있으면 함께 표시하고, 없으면 "인사이트 생성" 버튼으로 만든다(결산 조회 GET은 읽기 전용 — 생성은 `POST /insights/generate`). 거래 변경 시 트리거로 무효화.
- 수치는 대시보드·예산 서비스를 그대로 재사용(`app/reports/`가 조합).

### 3.10 달력
- `/calendar` — 월 달력에 날짜별 수입(`+`)·지출(`−`)과, 둘 다 있는 날은 그날 합계를 표시하고, 날짜를 누르면 그날 거래를 아래에 보여준다(보기 전용). 월 이동(화살표, 또는 제목을 눌러 연도·월을 골라 바로 이동), 수입/지출/합계 요약.
- 일별 집계는 월 요약과 같은 기준이라 일별 지출의 합이 월 지출과 일치. 좁은 화면에서는 100만 원 이상을 `300만`처럼 줄여 표시(정확한 값은 `aria-label`과 아래 목록).

### 3.11 결제수단
- 거래마다 "어떻게 냈나"를 카테고리와 별개의 축으로 둔다. 자동값은 출처에서 정해진다: 카드 명세서 → `card:<카드사>:<끝4자리>`, 은행 내역 → `transfer`, 그 외(직접 입력 등) → `unknown`(미지정).
- 사용자가 고치면 `payment_method_override`에 저장하고 읽는 쪽은 생성 컬럼 `effective_payment_method`만 본다. null로 되돌리면 자동값.
- 하나은행 내역은 전부 계좌이체로 분류된다(통장 안의 카드대금 출금·현금 인출을 구분하지 않음). 신용/체크 구분은 없다.

### 3.12 카드 내역 자동 가져오기 (선택 기능)
- 거래내역 제목 줄의 **"카드 연결"**에서 카드사(삼성·우리·NH농협)를 고르고 카드사 홈페이지 아이디·비밀번호를 넣으면 연결된다. 연결되면 최근 90일 승인내역을 가져오고, 이후 **"지금 가져오기"**를 누르면 지난번 끝에서 30일을 겹쳐 새 내역만 더한다(그 사이 취소된 거래를 잡기 위해서다). **연결은 6시간만 유지된다** — 그동안은 로그인 정보를 다시 묻지 않고, 지나면 서버가 CODEF에 등록된 로그인을 지워 다시 연결해야 한다(가져온 거래는 남는다). 카드사가 로그인 정보를 거절하면 연속 몇 번 거절됐는지 연결 화면에 보여준다.
- 서버에 조회 업체(CODEF) 키(`CODEF_CLIENT_ID`·`CODEF_CLIENT_SECRET`·`CODEF_PUBLIC_KEY`)가 없으면 버튼이 보이지 않는다(`settings.sync_enabled`).
- 비밀번호는 저장하지 않는다 — CODEF 공개키로 암호화해 CODEF에만 보내고, `connections` 테이블에는 CODEF가 준 `connected_id`만 둔다(**마이그레이션 0019**).
- 카드사 로그인·조회가 수십 초 걸려서 연결과 가져오기는 **백그라운드 작업**이다. 요청은 바로 202를 돌려주고, 화면이 `GET /connections`를 2초마다 다시 물어 상태(연결 중·가져오는 중)를 보여준다. 진행 표시는 Redis(`conn:busy:*`, TTL 10분)에 둔다.
- 저장은 업로드와 같은 길을 탄다: 같은 자동 분류(내가 고친 분류 우선), 승인번호 기준 중복 제거, 결제수단은 엑셀로 올린 같은 카드와 같은 키(`card:samsung:1234`). source_type은 `<카드사>_card_codef`.
- 취소: 카드사마다 알리는 방식이 달라(삼성은 음수 행, 우리·농협은 원거래에 표시) 모두 "원거래 + 음수 취소 행"으로 맞춘다. 먼저 가져온 거래가 나중에 취소되면 다음 가져오기에서 취소 행만 추가된다.
- 같은 카드사의 엑셀로 이미 올린 거래는 날짜·금액·취소 여부가 같으면 건너뛴다(엑셀에 승인번호가 없는 카드사가 있어서).
- 제한: 연결 시도 시간당 5회(비밀번호 오류로 카드사 계정이 잠기지 않게), 가져오기 시간당 10회.
- 조회 업체는 갈아 끼울 수 있다 — `app/providers/`에 같은 함수 세 개를 가진 모듈을 추가한다.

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
| GET | `/transactions` | 거래 목록(month/date/category/search/payment_method/limit/offset), `source_type` 포함 | ✓ |
| POST | `/transactions` | 직접 입력 `{kind: expense\|income, txn_date, amount, merchant, category?, payment_method?}` → 201 거래. 미래 날짜 400 `FUTURE_DATE` | ✓ |
| GET | `/transactions/months` | 거래 있는 월 목록(DESC) | ✓ |
| PATCH | `/transactions/{id}` | 카테고리 오버라이드 → `{same_merchant_pending, merchant}` | ✓ |
| POST | `/transactions/{id}/apply-to-merchant` | 같은 정규화 가맹점의 다른 거래(직접 수정 제외)에 카테고리 일괄 적용 → `{updated}` | ✓ |
| PATCH | `/transactions/{id}/payment-method` | 결제수단 지정 `{payment_method}`(null이면 자동값으로) | ✓ |
| GET | `/transactions/payment-methods` | 내 거래에 쓰인 결제수단과 붙여 둔 이름 | ✓ |
| PUT | `/transactions/payment-methods/name` | 결제수단(카드)에 이름 붙이기 `{method, name}`(빈 값이면 지움) | ✓ |
| GET | `/categories` | 내가 추가한 카테고리 목록 `{key, name, cost_type, count}` | ✓ |
| GET | `/categories/builtin` | 기본 카테고리 목록 `{key, hidden, deletable, count}` | ✓ |
| POST | `/categories` | 카테고리 추가 `{name, cost_type?}` → 201 `{key, name, cost_type}`. 중복 409 `DUPLICATE_CATEGORY_NAME`, 한도 400 `CATEGORY_LIMIT_REACHED` | ✓ |
| PATCH | `/categories/{key}` | 이름·고정비/변동비 변경 `{name?, cost_type?}` | ✓ |
| DELETE | `/categories/{key}` | 삭제 — 추가 카테고리 또는 기본 카테고리(쓰던 거래는 자동 분류값·미분류로, 그 카테고리 예산 삭제). 삭제할 수 없는 기본 카테고리는 400 `CATEGORY_NOT_DELETABLE` | ✓ |
| POST | `/categories/{key}/restore` | 삭제한 기본 카테고리 되살리기 | ✓ |
| DELETE | `/transactions/{id}` | 거래 삭제(본인 것만, 하드 삭제 — 같은 명세서 재업로드 시 다시 들어옴) | ✓ |
| GET | `/dashboard/summary` | 요약 지표(지출/수입/순저축/저축률) | ✓ |
| GET | `/dashboard/by-category` | 카테고리별 지출 | ✓ |
| GET | `/dashboard/by-day` | 달력용 일별 지출·수입·건수(거래가 있는 날만) | ✓ |
| GET | `/dashboard/cashflow-by-month` | 월별 지출 vs 수입(`last_n`) | ✓ |
| GET | `/dashboard/category-trend` | 카테고리별 월 지출 추이(`last_n`) → `{months, categories:[{category, amounts, total}]}` | ✓ |
| GET | `/dashboard/by-payment-method` | 결제수단별 지출(금액·건수·이름) | ✓ |
| GET | `/dashboard/by-cost-type` | 고정비·변동비 합계와 카테고리별 지출 → `[{cost_type, amount, count, categories}]` | ✓ |
| GET | `/dashboard/top-merchants` | Top 가맹점(`limit`) | ✓ |
| GET | `/budgets/status?month=YYYY-MM` | 월 예산 현황(예산·사용액·비율·월말 예상·상태) | ✓ |
| PUT | `/budgets` | 예산 설정 `{category, amount}`(이번 달부터, null=해제, `_total`=총액) | ✓ |
| GET | `/reports/monthly?month=YYYY-MM` | 월 결산(month 생략 시 기본 월). 요약·Top5·전월 대비 변화·예산 성적표·저장된 인사이트(없으면 null) | ✓ |
| GET | `/connections` | 카드사 연결 상태 → `{enabled, connections:[{institution, name, state, last_synced_at, last_inserted, last_skipped, error}]}` (키 없는 서버는 `enabled:false`) | ✓ |
| POST | `/connections` | 카드사 연결 시작 `{institution, login_id, password}` → 202 (백그라운드로 연결 후 첫 가져오기) | ✓ |
| POST | `/connections/sync` | 연결된 카드사 내역 지금 가져오기 → 202 `{started}` | ✓ |
| DELETE | `/connections/{institution}` | 연결 해제(CODEF 쪽 로그인도 삭제, 거래는 남김) | ✓ |
| GET | `/insights?month=YYYY-MM` | 캐시된 월간 인사이트(없으면 null) | ✓ |
| POST | `/insights/generate` | 인사이트 생성/재생성(`?force`, body `{month}`) | ✓ |

주요 에러 코드: `INVALID_CREDENTIALS`, `WEAK_PASSWORD`, `EMAIL_ALREADY_EXISTS`, `TOO_MANY_REQUESTS`, `INVALID_FILE_TYPE`, `NOT_FOUND`, `INVALID_MONTH_FORMAT`, `INVALID_LAST_N`, `INVALID_CATEGORY`, `FUTURE_DATE`, `DUPLICATE_CATEGORY_NAME`(409), `CATEGORY_LIMIT_REACHED`, `BUDGET_EXCEEDED`(503), `INSIGHT_GENERATION_FAILED`(502), `SYNC_DISABLED`(404), `UNSUPPORTED_INSTITUTION`, `CONNECTION_BUSY`(409), `NOT_CONNECTED`(404), `DISCONNECT_FAILED`(502).

---

## 5. 프론트엔드 (페이지 / 라우트)

| 경로 | 페이지 | 비고 |
|---|---|---|
| `/` | 랜딩 | Guest Demo / 로그인 진입 |
| `/guest` | 게스트 데모 | 로그인 없이 시드 거래 열람 |
| `/login`, `/signup` | 인증 | |
| `/app` | 거래내역 | 제목 줄 업로드 + 필터 줄(직접 입력 · 기간 · 결제수단 · 카테고리 · 검색) + 월별 거래 표(카테고리·결제수단 수정, 고정비/변동비 표시, 삭제) |
| `/calendar` | 달력 | 날짜별 지출·수입, 날짜를 누르면 그날 거래 |
| `/report` | 결산 | 닫힌 달 요약·예산 성적표·전월 대비 변화·Top 5·인사이트 |
| `/budget` | 예산 | 총액·카테고리별 월 예산 설정, 진행률·월말 예상·주의/초과 |
| `/dashboard` | 대시보드 | 월간 인사이트 + 예산 요약 + 지표 + 현금흐름·카테고리 차트 + 고정비·변동비 + 카테고리별 추이 + 결제수단별 지출 + Top 가맹점 |

`/app`·`/calendar`·`/dashboard`·`/budget`·`/report`는 `ProtectedRoute`로 보호(부팅 시 토큰 재수화 후 판정). 서버 상태는 전부 TanStack Query(`lib/queries.ts`의 쿼리 키 팩토리 + useQuery/useMutation 훅)로 관리.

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
| **W6** | 운영·사용성 | 가맹점 정규화, 설치형 PWA, 거래 삭제, 일일 DB 백업, 가동 확인 |
| **W7** | 예산 | 월 예산 + 초과 경고, 수정 학습 기반 자동 분류, 같은 가맹점 일괄 변경, 레거시 `.xls` |
| **W8** | 결산 | 월 결산 리포트, 현금 거래 직접 입력 |
| **0.8.0** | 코드 리뷰 반영 | 취소 거래 상계, 중복 행 구분, 인증·업로드 안전장치, 배포 헬스 게이트·롤백 |
| **이후** | 보기·분류 | 우리카드 이용내역 파서, 달력, 결제수단, 추가 카테고리, 카테고리 추이·고정 색, 월별 표 거래내역, 필터 줄·업로드 위치 정리 |

---

## 7. 운영 / 배포

- **웹**: main 푸시 시 Vercel 자동 배포.
- **API**: `main`에서 CI가 통과한 뒤에만 GitHub Actions(`Deploy API`)가 배포한다 → GHCR 이미지 빌드(커밋 SHA 태그) → Lightsail에서 `migrate` 서비스로 `alembic upgrade head` → 새 컨테이너 기동 → 헬스 확인, 실패 시 자동 롤백.
- **CI**: 모든 push/PR에서 web(lint+build+test) + api(ruff+mypy+pytest) 실행.
- **환경변수(API)**: `DATABASE_URL`, `JWT_SECRET`, `WEB_ORIGIN`, `REDIS_URL`, `ADMIN_EMAIL`/`ADMIN_PASSWORD_HASH`, **`ANTHROPIC_API_KEY`**, `ANTHROPIC_MONTHLY_BUDGET_USD`, `SIGNUP_ENABLED`(공개 가입 차단), `CODEF_CLIENT_ID`·`CODEF_CLIENT_SECRET`·`CODEF_PUBLIC_KEY`·`CODEF_API_BASE`(카드 내역 자동 가져오기 — 없으면 기능 꺼짐), `BACKUP_S3_URI`(백업 오프사이트 업로드). 운영은 Lightsail `/opt/spendlens/.env`.

---

## 8. 알려진 한계 / 후속

- **`ANTHROPIC_API_KEY` 없이도 핵심은 동작**: 인사이트는 룰 기반 폴백, 분류는 룰북으로 처리. 키를 설정하면 LLM 인사이트(더 풍부) + unknown 가맹점 LLM 분류가 추가로 켜짐. `settings.llm_enabled`(placeholder 키가 아니면 True)로 분기.
- **모든 "지출" 집계는 소비 기준** — `transfer`(이체)·`savings`(저축)를 일관되게 제외한다(`NON_SPENDING_CATEGORIES`): 지출 총액/전월/건수(summary), 카테고리 도넛(by_category), 현금흐름 지출(cashflow expense), Top 가맹점(top_merchants), 고정비/변동비(by_cost_type). effective_category 기준이라 이체를 실제 지출 카테고리로 재분류하면 자동 포함. (이체는 저축성·지출성이 섞여 라벨 없이는 성격 불명, 저축은 비소비.)
- 웹 번들: 라우트 코드 스플리팅 적용 — 초기 번들 gzip ~83KB, 대시보드의 Tremor+recharts(gzip ~231KB)는 `/dashboard` 방문 시 지연 로딩. (대시보드 청크 자체는 여전히 큼 — 추가로 recharts/tremor 분리 여지 있음.)
- 우리카드: 같은 기간을 이용대금명세서와 이용내역 두 형식으로 모두 올리면 중복 집계된다(승인번호가 없어 대조 불가).
- 카드 내역 자동 가져오기: 버튼을 눌러야 가져온다(정해진 시각에 자동 실행 없음). 연결을 계속 유지하는 선택지는 없다(6시간 고정). 만료된 연결은 5분 주기로 지우므로 최대 5분 늦을 수 있고, 서버가 꺼져 있거나 CODEF가 삭제를 거절하는 동안에는 더 늦어진다(다시 시도한다). 로그인 거절 횟수는 이 서비스로 시도한 것만 세고, CODEF 오류 코드가 아니라 카드사가 준 설명에 비밀번호·아이디가 언급됐는지로 가린다 — 카드사가 실제로 센 횟수와 다를 수 있다. 은행 통장·인증서 로그인 미지원. 먼저 가져온 뒤 같은 기간의 엑셀을 올리면 중복된다(반대 순서는 걸러짐). 날짜·금액이 같은 서로 다른 거래가 엑셀과 가져온 내역에 엇갈려 있으면 하나가 빠질 수 있다. 계정을 지울 때(`ops/delete_user`)는 CODEF에 등록된 로그인을 먼저 지우고, 못 지우면 계정도 지우지 않는다(`--keep-provider-logins`로 건너뛸 수 있다). 가져온 지 30일이 넘은 거래가 취소되면(우리·NH농협카드) 취소가 반영되지 않는다. 가져온 거래를 지워도 30일 안의 것은 다음 가져오기에서 다시 들어온다. CODEF가 주는 가맹점 업종은 `raw_row`에 저장만 하고 분류에는 아직 쓰지 않는다.
- 추가 카테고리: 색을 직접 고를 수 없다. 고정비/변동비는 카테고리 단위로만 정한다(거래별 지정 없음).
- 미구현(carry-over): 추가 카드사 파서(현대/신한/국민 등), 비밀번호 재설정/이메일 인증(SMTP), 모바일 푸시. 상세 `docs/retros/w3.md`.
