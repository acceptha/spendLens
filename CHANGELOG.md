# Changelog

## Unreleased

### Added
- **카드 내역 자동 가져오기** — 삼성·우리·NH농협카드를 연결하면 승인내역을 받아 온다(조회 업체 CODEF 경유). 거래내역의 "카드 연결"에서 카드사 홈페이지 아이디·비밀번호로 연결하고 "지금 가져오기"로 새 내역을 더한다. 비밀번호는 저장하지 않는다. 가져올 때마다 지난번 끝에서 30일을 겹쳐 받아 그 사이 취소된 거래를 반영한다. 서버가 내려갈 때는 진행 중인 가져오기를 취소하고 잠금을 푼다. 서버에 `CODEF_*` 키가 없으면 기능이 숨겨진다. `app/providers/`, `app/connections/`, `GET/POST /connections`, `POST /connections/sync`, `DELETE /connections/{institution}`. **마이그레이션 0019.**
- **달력에서 달 바로 고르기** — 달력 제목("2026년 12월")을 누르면 연도를 넘기고 월을 골라 그 달로 바로 이동한다. 거래가 있는 달은 점으로 표시, "이번 달"로 돌아가기.
- **기본 카테고리 삭제·되살리기** — 안 쓰는 기본 카테고리를 사용자별로 삭제할 수 있다(미분류·받은 돈·카드대금·내 계좌 이체 제외). 삭제하면 고르는 목록에서 빠지고, 그 카테고리의 거래는 미분류로 바뀌며 예산이 지워진다. 이후 자동 분류가 그 카테고리를 내면 미분류로 저장한다. 되살릴 수 있지만 바뀐 거래는 돌아오지 않는다. `DELETE /categories/{기본 키}`, `POST /categories/{key}/restore`, `GET /categories/builtin`. **마이그레이션 0016.**
- **거래에서 바로 카테고리 추가** — 거래의 카테고리 칩 목록 아래 "+ 새 카테고리"에서 이름과 고정비/변동비를 넣으면 카테고리가 만들어지고 그 거래에 바로 지정된다.
- **달력** (`/calendar`) — 날짜별 지출·수입을 월 달력으로 보고, 날짜를 누르면 그날 거래를 확인. `GET /dashboard/by-day`, `GET /transactions?date=`.
- **결제수단** — 거래마다 카드별·현금·계좌이체를 구분(자동값은 출처에서, 사용자가 수정 가능). 거래내역 칩·필터, 직접 입력의 결제수단, 대시보드 "결제수단별 지출", 카드 이름 붙이기. **마이그레이션 0012.**
- **사용자 추가 카테고리** — 자기만의 카테고리를 만들어 거래·필터·예산·대시보드·결산에서 기본 카테고리처럼 사용. 삭제하면 그 거래는 자동 분류값으로 돌아간다. `app/categories/`, **마이그레이션 0013.**
- **카테고리별 지출 추이** — 대시보드에서 카테고리를 골라 최근 6개월 월별 지출을 그래프·표로. `GET /dashboard/category-trend`.
- **카테고리 고정 색** — 칩·필터·도넛·추이 그래프에서 같은 카테고리는 항상 같은 색.
- 파일을 화면 어디에든 끌어다 놓아 업로드. 업로드 자리가 끌어다 놓을 수 있는 곳임을 점선 상자와 안내 문구로 표시.
- 업로드 진행 막대와 완료·실패 알림(하단 토스트).
- **우리카드 "이용내역 조회" 엑셀 파서** (국내·해외, `woori_card_usage_xlsx`) — 기존 파서는 "이용대금명세서"만 인식해 이용내역 파일이 `UNKNOWN_CARD_FORMAT`으로 거절됐다. 연도는 제목의 조회 기간에서 가져오고, 같은 행의 취소금액은 원거래(+)·취소 행(−)으로 나눠 저장한다. 해외는 두 줄짜리 거래를 한 건으로 합친다. **같은 기간을 이용대금명세서와 이용내역 두 형식으로 모두 올리면 중복 집계된다**(명세서에 승인번호가 없어 서로 대조 불가).

### Fixed
- **Redis 호출에 타임아웃** (연결 2초, 명령 3초) — Redis가 응답 없이 멈추면 로그인·`/healthz`가 함께 멈추던 문제. rate limit의 fail-open도 오류가 올라와야 동작한다.
- `httpx`를 운영 의존성으로 선언 — CODEF 호출이 쓰는데 dev 그룹에만 있어, 다른 패키지가 끌어와서 동작하고 있었다.
- **계정 삭제(`ops/delete_user`)가 CODEF에 등록된 카드사 로그인을 먼저 지운다.** 못 지우면 계정도 지우지 않는다(`--keep-provider-logins`로 건너뛸 수 있다).

### Removed
- `PATCH /transactions/{id}/essential`, `GET /dashboard/by-essential`, 응답의 `essential_override`·`effective_essential`.

### Changed
- **카드사 연결을 6시간만 유지한다.** 그동안은 로그인 정보를 다시 넣지 않고 가져올 수 있고, 6시간이 지나면 서버가 CODEF에 등록된 카드사 로그인을 지운다(5분 주기). 그 뒤에는 다시 연결한다. 이미 가져온 거래는 남는다. 연결 화면에 유지 종료 시각을 보여준다. `GET /connections`의 `expires_at`. **마이그레이션 0020** — 이미 있던 연결은 적용 시점부터 6시간 뒤 끝난다.
- **카드사가 로그인 정보를 거절한 횟수를 보여준다.** 연결 화면에 "연속 N번 거절"과 카드사 잠금 기준(보통 5번)을 안내하고, 3번째부터는 카드사 홈페이지에서 먼저 확인하도록 권한다. 연결에 성공하면 0으로 돌아간다. `GET /connections`의 `login_failures`.
- **화면 디자인을 밝은 테마로 바꿨다.** 흰 둥근 카드, 남보라 포인트 색, Noto Sans KR. 어두운 테마는 없앴다. 휴대폰 폭에서는 메뉴가 화면 아래 탭으로 내려간다. 거래내역은 표 대신 그 달 한 줄 머리글(지출·수입·합계)과 날짜별 카드로 보여주고, 거래마다 카테고리 아이콘과 부호 붙은 금액(나간 돈 `−`, 들어온 돈·환불 `+`)이 나온다. 달력은 고른 날을 채운 동그라미로, 오늘을 테두리 동그라미로 표시한다.
- **거래내역**: 카테고리 칸이 두 줄 — 윗줄에 대분류(수입 / 변동비 / 고정비 / 합계 제외), 아랫줄에 카테고리. 월 헤더에 수입이 있는 달은 합계(수입 − 지출)도 보여준다.
- **달력**: 날짜 칸에 수입은 `+`, 지출은 `−`를 붙여 보여주고, 수입과 지출이 둘 다 있는 날은 그날 합계를 한 줄 더 보여준다.
- **카테고리를 수입 / 지출(변동비·고정비) / 합계 제외로 다시 짰다 (기본 20개).** "수입" → **월급 · 용돈 · 부수입 · 받은 돈**, "이체" → **받은 돈**(입금) · **보낸 돈**(출금, 변동비) · **카드대금**. **저축**은 고정비 지출이 됐다. 새 **카드대금 · 내 계좌 이체**는 두 번 집계되는 돈이라 지출·수입 합계에서 뺀다. **숫자가 달라진다**: 그동안 빠져 있던 저축·보낸 돈이 지출과 예산에, 받은 돈이 수입에 들어간다. 직접 입력의 수입은 수입 카테고리만 고른다(기본 받은 돈). **마이그레이션 0018**이 기존 `income`·`transfer` 거래를 내용과 금액 방향에 따라 옮긴다.
- **기본 카테고리 "기타" 삭제 (16개 → 15개).** "미분류"와 역할이 겹쳐 하나로 합쳤다. **마이그레이션 0017**이 기존 `etc` 거래·예산을 `unknown`으로 옮긴다(되돌려도 다시 나뉘지 않는다). Redis 분류 캐시 키는 `category:v3:`. 
- 카테고리 고르는 목록(거래의 칩, 카테고리 필터)을 **지출 · 변동비 / 지출 · 고정비 / 수입 / 합계 제외**로 묶어 보여준다.
- **필수/비필수 → 고정비/변동비.** 고정비/변동비는 카테고리가 정한다. 거래내역의 필수/비필수 토글은 고정비/변동비 표시로 바뀌었고(바꾸려면 카테고리를 바꾼다), 추가 카테고리는 만들 때 고정비/변동비를 고른다(`POST·PATCH /categories`의 `cost_type`). 인사이트의 절약 포인트는 변동비 중 최대 카테고리. **마이그레이션 0015**: `user_categories.cost_type` 추가, `transactions.essential_override` 삭제 — 거래에 직접 지정했던 필수/비필수 값은 사라진다.
- **기본 카테고리 19개 → 16개.** 점심·저녁 → **식비**(`food`), 커피·간식·야식 → **간식**(`snack`), 공과금 → **주거**(`housing`). **마이그레이션 0014**가 기존 거래·예산의 키를 옮긴다(합쳐지는 예산이 같은 시작 월이면 금액을 더함). 합친 것은 되돌려도 다시 나뉘지 않는다. Redis 분류 캐시 키는 `category:v2:`.
- **대시보드**: "필수 vs 비필수" 도넛 → **고정비 · 변동비** 카드(합계·비중, 그 안의 카테고리별 지출). 고정비는 주거·통신·보험·구독, 나머지 지출 카테고리는 변동비. `GET /dashboard/by-cost-type`.
- **거래내역**: 한 줄 목록 → 월 하나가 카드 하나, 그 안에 표(날짜·가맹점·카테고리·결제수단·금액). 월 헤더에 그 달 수입·지출 합. 시각은 날짜 옆에 표시.
- **필터 줄**: `+ 직접 입력` │ 기간 · 결제수단 · 카테고리 · 검색 순서. 검색창은 고정 폭 + 돋보기·지우기 버튼, 고른 카테고리는 칩으로 표시, "전체 초기화".
- **업로드 위치**: 화면 맨 위 큰 상자 → 제목 줄. 큰 상자는 거래가 하나도 없을 때만 목록 자리에 나온다.
- **카테고리 관리**: 카테고리 필터 목록 아래 "카테고리 추가·관리"에서 여는 팝업. 변동비·고정비 두 칸에 기본 카테고리와 추가 카테고리를 함께 보여주고, 칸 아래에서 바로 추가한다(어느 칸이냐가 고정비/변동비). 카테고리마다 거래 수를 보여주고, 이름 변경·삭제 확인은 그 자리에서 한다. `GET /categories` 응답에 `count` 추가.
- 결산 요약을 지출·수입·순저축 세 카드로 분리.
- API 입력 검증의 `CategoryLiteral` 제거 — `rulebook.CATEGORIES`를 직접 본다(목록이 한 곳 줄어듦).

## 0.8.0 — 2026-12-01 (코드 리뷰 반영: 집계 정확성·보안·운영 안전장치)

### Fixed
- **취소 거래가 지출로 집계되던 문제** — 카드사 명세서는 취소를 "원거래(+) + 취소 행(−)"으로 내려준다. 취소 행을 음수 + `is_canceled`로 저장하고 대시보드·예산·결산의 모든 지출 집계에서 상계한다(수입으로 세지 않음). 삼성카드 취소 행은 원거래와 승인번호가 같아 dedup에 걸려 저장조차 되지 않았다 → 취소 행 전용 dedup 키. 마이그레이션 0010이 기존 우리카드 취소 행의 부호를 바로잡는다. **삼성카드는 해당 명세서를 다시 업로드해야** 취소 행이 들어온다.
- **승인번호 없는 명세서(우리카드·하나은행)에서 같은 날·같은 가게·같은 금액의 정상 거래가 하나로 합쳐지던 문제** — 파일 안의 n번째 동일 행에 순번을 붙여 구분(첫 행의 키는 그대로라 기존 데이터와 호환). 명세서를 다시 올리면 빠졌던 거래만 추가된다.
- LLM 키가 없어도(placeholder) 업로드가 가맹점마다 실패할 Anthropic 호출을 하던 문제. 같은 가맹점은 업로드당 한 번만 분류한다.
- refresh 토큰 회전이 원자적이지 않아 동시 요청 두 개가 모두 통과하던 문제. 오래된 폐기 토큰의 재사용은 전 세션을 끊는다. 만료 토큰은 로그인 시 정리.
- 업로드가 트랜잭션 없이 실행돼 중간 실패 시 반쪽 업로드가 남던 문제. 파싱은 스레드에서 실행(이벤트 루프 블로킹 제거), 압축 폭탄 가드(해제 후 100MB) 추가.
- 검색어의 `%`·`_`가 와일드카드로 해석되던 문제.

### Changed
- 로그인 rate limit: **실패만** 센다(IP 5회/시간) + 계정(이메일) 기준 10회/시간 추가 — IP(X-Forwarded-For) 위조로 우회할 수 없다. Redis 장애 시에는 통과(fail-open).
- `GET /reports/monthly`는 읽기 전용 — 인사이트를 자동 생성하지 않는다. 웹 결산 화면에 "인사이트 생성" 버튼.
- `/healthz`가 DB·Redis까지 확인(실패 시 503).
- 거래 목록: 200건 고정 → "더 보기"로 200건씩 추가, 표시 건수 안내.
- 집계 SQL: `transactions.effective_category` 생성 컬럼(마이그레이션 0011)과 `SPEND_SQL` 상수로 조건을 한곳에. 월 필터는 인덱스를 타는 날짜 범위 조건. `summary`는 쿼리 3회 → 1회.
- 배포: CI 통과 후에만 배포, 마이그레이션을 `migrate` 서비스로 분리, 커밋 SHA 태그 + 헬스 게이트 + 자동 롤백. API 컨테이너는 비루트 사용자로 실행.
- 백업: `BACKUP_S3_URI` 설정 시 오프사이트 업로드.

### Added
- `SIGNUP_ENABLED` 설정(공개 가입 차단), 가입 전체 한도(100회/시간).
- `python -m app.ops.delete_user` — 운영 계정 삭제 스크립트(마이그레이션 대신).
- CI: mypy, 웹 ESLint(설정 파일이 없어 동작하지 않던 것을 복구), 카테고리 목록 동기화 테스트.

### Removed
- 미사용 의존성 `pandas`.

## W4 — 2026-06-10 (분석 고도화)

### Added
- `POST /insights/generate` (body `{month}`, `?force`) + `GET /insights?month=` — Claude Haiku 월간 인사이트(구조화 하이라이트 top_growth/anomaly/saving_tip), 온디맨드 + `monthly_insights` DB 캐시. 예산초과 503 BUDGET_EXCEEDED, LLM 실패 502 INSIGHT_GENERATION_FAILED.
- `app/insights/` 모듈 (llm + service + routes + schemas)
- `GET /dashboard/cashflow-by-month?last_n=` — 월별 지출+수입 결합 추세
- `GET /dashboard/by-essential?month=` — 필수/비필수 합계
- `PATCH /transactions/{id}/essential` — 3-state 토글 (필수/비필수/자동)
- `app/categorization/essential.py` — 카테고리 → 필수 기본 매핑(파생 계산)
- Frontend `components/{InsightCard,MetricStrip,CashflowChart,EssentialDonut,EssentialToggle}.tsx` + B+ 대시보드 레이아웃

### Changed
- `GET /dashboard/summary` — `income_total` / `net_savings` / `savings_rate` 추가 (수입은 이체 제외)
- `GET /transactions` 응답 — `essential`/`essential_reason` 제거 → `essential_override` / `effective_essential`
- 마이그레이션 0004 — `transactions.essential_override` 컬럼 + `monthly_insights` 테이블

### Removed
- `GET /dashboard/by-month` — `cashflow-by-month`로 대체

## W3 — 2026-05-21

### Added
- `PATCH /transactions/{id}` — 사용자 카테고리 오버라이드 (`user_category_override` 컬럼, 19 enum Literal 검증, 404 NOT_FOUND, 422 invalid enum)
- `GET /transactions` 쿼리 파라미터 (`?month=YYYY-MM&category=csv&search=...&limit=...&offset=...`) — 필터/검색/페이지네이션. 카테고리 필터는 `effective_category` 기준.
- `GET /transactions/months` — 월 dropdown 옵션 (DISTINCT YYYY-MM DESC)
- 4 dashboard aggregate API: `/dashboard/{summary,by-category,by-month,top-merchants}` — 모두 `amount > 0` (출금) 기준
- `app/dashboard/` 모듈 (service + routes, raw SQL)
- 카테고리 enum **14 → 19** (+ `savings`, `insurance`, `income`, `transfer`, `housing`)
- 통장 룰북 5 패턴 (정기적금/CMS·보험/월급/이체/월세)
- LLM 시스템 프롬프트 갱신 — 통장 적요까지 포괄, `len(CATEGORIES)` 동적
- Frontend `components/Nav.tsx` — 헤더 nav (거래내역/대시보드/로그아웃, 활성 링크 강조)
- Frontend `components/CategoryChip.tsx` — 19 enum 인라인 드롭다운, 낙관적 업데이트 + 실패 시 롤백, outside click close
- Frontend `components/FilterBar.tsx` — 월 dropdown + 카테고리 multi-select + 가맹점 검색
- Frontend `routes/dashboard.tsx` (Tremor 4 위젯) — DonutChart + BarChart + Top 5 + 전월 대비 Metric
- Tailwind `darkMode: "class"` + `<html class="dark">` — Tremor 다크 테마 활성화

### Changed
- `TransactionOut` 응답에 `auto_category` / `user_category_override` / `effective_category` 추가
- `seed/routes.py`가 응답 시 TransactionRow shape 정렬 (id/auto_category/user_category_override/effective_category fallback)
- `transactions/routes.py` SELECT가 3 신규 컬럼 노출 (`COALESCE(user_category_override, category)`)
- 모든 dashboard 집계는 `amount > 0` (출금)만 — 입금/소득 분석은 W4+

### Migrations
- `0003_add_user_category_override` — `transactions.user_category_override TEXT NULL`

### Dependencies
- Frontend: `@tremor/react` 3.18.7 추가 (대시보드 차트)

### Tests
- W2 116 → W3 157 신규 + frontend 5 파일 18 tests (Nav 3 / CategoryChip 4 / FilterBar 4 / TransactionList 3 / signup 4)

## W2 — 2026-05-19

### Added
- `POST /auth/signup` — 즉시 가입, 비밀번호 정책 (8자 + 영문 + 숫자), 자동 로그인 토큰 발급
- IP 기반 rate limit (시간당 5회) — `/auth/signup`, `/auth/login` 양쪽 적용. 429 TOO_MANY_REQUESTS + Retry-After
- Redis 7 컨테이너 (rate limit + categorization 캐시 + LLM 비용 카운터)
- `app/categorization/` 모듈: rulebook → Redis 캐시 → 예산 체크 → Claude Haiku LLM → "unknown" 폴백
- `ANTHROPIC_MONTHLY_BUDGET_USD` 비용 가드 (월 $5 기본; 초과 시 LLM 호출 silent skip → "unknown")
- `parsers/registry.py`: 헤더 시그니처로 카드사/은행 자동 감지
- **우리카드** XLSX 파서 (`이용대금명세서 상세 내역`, MM.DD 일자 → 연도 추론, 승인번호 없음 → fallback dedup)
- **하나은행 통장** XLSX 파서 (`거래내역조회`, 출금=양수/입금=음수, full datetime)
- `/signup` React 페이지 + 에러 코드 한글 매핑 (WEAK_PASSWORD, EMAIL_ALREADY_EXISTS, TOO_MANY_REQUESTS)

### Changed
- W1 `app/parsers/simple_rules.py` 삭제 → `app/categorization/rulebook.py`로 통합 (정규식 + 14 카테고리 enum)
- `transactions/upload` 흐름: 파일 업로드 시 자동 카드사/은행 감지 → 거래마다 `await classify()` 호출 → DB 저장
- main 직접 commit → **feature 브랜치 + PR squash merge** 흐름으로 전환

### Spec Scope Change
- spec §9의 "통장/체크카드 거래 (W4+)"를 W2로 편입 — Phase 7이 하나카드 → 하나은행 통장으로 변경 (사용자 보유 명세서 현황 반영)

### Migrations
- `0002_add_llm_usage_log` — LLM 호출 감사 테이블 (model, tokens, cost_usd, purpose, merchant_normalized)

### Tests
- W1 (~57) → W2 (~116). 신규: password policy 5, rate limit 4, signup 4, categorization rulebook 17 + cache 7 + budget 4 + service 6 + LLM 4, registry 5, woori parser 8, hana bank parser 8.

## W1 — 2026-05-12

Initial release. Samsung XLSX parser, ENV-seeded single user, JWT auth (15m access + 7d refresh httpOnly cookie), guest mode with seed data, Vercel + Lightsail + Caddy + Supabase→PostgreSQL.
