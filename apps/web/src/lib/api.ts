import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import type { CostType } from "./categories";
import { useAuth } from "../stores/auth";

// 운영: 같은 출처 /api → Vercel rewrite가 API로 프록시 (vercel.json). CORS·교차 사이트 쿠키 문제 없음.
// 개발: VITE_API_BASE 또는 로컬 API 직접 호출.
const API_BASE = import.meta.env.PROD
  ? "/api"
  : (import.meta.env.VITE_API_BASE ?? "http://localhost:8000");

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const token = useAuth.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshing: Promise<string | null> | null = null;

/** Refresh the access token using the httpOnly refresh cookie. Deduped across
 *  concurrent callers. Used both by the 401 retry interceptor and the on-boot
 *  rehydration in App. Resolves to the new token, or null if there's no valid session. */
export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const resp = await axios.post(
          `${API_BASE}/auth/refresh`,
          {},
          { withCredentials: true },
        );
        const newToken = resp.data.access_token as string;
        useAuth.getState().setAccess(newToken);
        return newToken;
      } catch {
        // 토큰을 여기서 null로 만들지 않는다. 부팅 시 익명 refresh가 실패해도
        // (그 사이) 로그인이 세팅한 토큰을 덮어쓰는 레이스를 피하기 위함.
        // 만료 세션 로그아웃은 401 인터셉터가 책임진다(아래).
        return null;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

api.interceptors.response.use(
  (r) => r,
  async (err: AxiosError) => {
    const original = err.config as
      | (InternalAxiosRequestConfig & { _retried?: boolean })
      | undefined;
    if (err.response?.status === 401 && original && !original._retried) {
      original._retried = true;
      const newToken = await refreshAccessToken();
      if (newToken) {
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      }
      // refresh 실패 = 세션 만료 → 로그아웃 (여기서만 토큰을 비운다)
      useAuth.getState().setAccess(null);
    }
    return Promise.reject(err);
  },
);

/** 거래 한 행. `?` 필드는 체험 모드(/seed/transactions) 데이터에 없어서 선택이다 —
 *  로그인 사용자 API(/transactions)는 항상 채워 보낸다. */
export type TransactionRow = {
  id: string;
  txn_date: string;
  txn_time: string | null;
  /** 지출은 양수, 수입은 음수. 취소 행(is_canceled)도 음수이며 지출을 차감한다. */
  amount: string;
  merchant_raw: string;
  category: string;
  auto_category: string;
  user_category_override: string | null;
  effective_category: string;
  card_last4?: string | null;
  is_canceled?: boolean;
  source_type?: string; // "manual" = 직접 입력
  /** 결제수단 키(lib/paymentMethods.ts). 사용자가 고친 값이 있으면 그 값, 없으면 자동값. */
  payment_method?: string;
  payment_method_override?: string | null;
};

/** 서버가 한 번에 주는 최대 행 수 (API의 limit 상한). */
const MAX_LIMIT_PER_REQUEST = 200;

/** 거래 목록. limit이 서버 상한(200)보다 크면 여러 번 나눠 받아 이어 붙인다 —
 *  호출부는 "지금까지 N건"만 알면 된다(더 보기 = limit을 늘린다). */
export async function fetchTransactions(params: {
  month?: string;
  /** 하루만(YYYY-MM-DD) — 달력에서 날짜를 눌렀을 때. */
  date?: string;
  paymentMethod?: string;
  category?: string[];
  search?: string;
  limit?: number;
}): Promise<TransactionRow[]> {
  const want = params.limit ?? 50;
  const rows: TransactionRow[] = [];
  for (let offset = 0; offset < want; offset += MAX_LIMIT_PER_REQUEST) {
    const size = Math.min(MAX_LIMIT_PER_REQUEST, want - offset);
    const q = new URLSearchParams();
    if (params.month) q.set("month", params.month);
    if (params.date) q.set("date", params.date);
    if (params.category && params.category.length)
      q.set("category", params.category.join(","));
    if (params.search) q.set("search", params.search);
    if (params.paymentMethod) q.set("payment_method", params.paymentMethod);
    q.set("limit", String(size));
    q.set("offset", String(offset));
    const { data } = await api.get<TransactionRow[]>(`/transactions?${q}`);
    rows.push(...data);
    if (data.length < size) break; // 마지막 페이지
  }
  return rows;
}

export async function fetchMonths(): Promise<string[]> {
  const { data } = await api.get<string[]>("/transactions/months");
  return data;
}

export type CategoryPatchResult = { same_merchant_pending: number; merchant: string | null };

export async function patchCategory(id: string, category: string): Promise<CategoryPatchResult> {
  const { data } = await api.patch<CategoryPatchResult>(`/transactions/${id}`, { category });
  return data;
}

/** 이 거래의 카테고리를 같은 가맹점의 다른 거래(직접 수정한 것 제외)에 일괄 적용. */
export async function applyCategoryToMerchant(id: string): Promise<{ updated: number }> {
  const { data } = await api.post<{ updated: number }>(`/transactions/${id}/apply-to-merchant`);
  return data;
}

export async function deleteTransaction(id: string): Promise<void> {
  await api.delete(`/transactions/${id}`);
}

export type SummaryResponse = {
  month: string;
  total_amount: string;
  transaction_count: number;
  prev_month: string;
  prev_month_total: string;
  prev_month_diff_pct: number | null;
  income_total: string;
  net_savings: string;
  savings_rate: number | null;
};
export type CategoryBucket = { category: string; amount: string; count: number };
export type CashflowBucket = { month: string; expense: string; income: string };
export type MerchantBucket = { merchant_raw: string; amount: string; count: number };
/** 고정비·변동비 한쪽의 합계와 그 안의 카테고리(금액 큰 순). 항상 fixed, variable 순서로 둘 다 온다. */
export type CostTypeBucket = {
  cost_type: CostType;
  amount: string;
  count: number;
  categories: CategoryBucket[];
};

export type InsightHighlight = {
  type: "top_growth" | "anomaly" | "saving_tip";
  title: string;
  detail: string;
};
export type InsightResponse = {
  month: string;
  summary: string;
  highlights: InsightHighlight[];
  generated_at: string;
};

export async function fetchSummary(month: string): Promise<SummaryResponse> {
  const { data } = await api.get<SummaryResponse>(`/dashboard/summary?month=${month}`);
  return data;
}
export async function fetchByCategory(month: string): Promise<CategoryBucket[]> {
  const { data } = await api.get<CategoryBucket[]>(`/dashboard/by-category?month=${month}`);
  return data;
}
/** 달력용 일별 집계. 거래가 있는 날만 온다. expense는 취소 상계 후(음수 가능). */
export type DayBucket = { date: string; expense: string; income: string; count: number };
export async function fetchByDay(month: string): Promise<DayBucket[]> {
  const { data } = await api.get<DayBucket[]>(`/dashboard/by-day?month=${month}`);
  return data;
}
export async function fetchCashflowByMonth(lastN: number = 6): Promise<CashflowBucket[]> {
  const { data } = await api.get<CashflowBucket[]>(`/dashboard/cashflow-by-month?last_n=${lastN}`);
  return data;
}
/** 사용자가 추가한 카테고리. */
export type CustomCategoryRow = {
  key: string; name: string; cost_type: CostType; count?: number;
};
/** 기본 카테고리 — hidden은 사용자가 삭제했다는 뜻, count는 그 카테고리인 거래 수. */
export type BuiltinCategoryRow = {
  key: string; hidden: boolean; deletable: boolean; count: number;
};
export async function fetchBuiltinCategories(): Promise<BuiltinCategoryRow[]> {
  const { data } = await api.get<BuiltinCategoryRow[]>("/categories/builtin");
  return data;
}
export async function restoreCategory(key: string): Promise<void> {
  await api.post(`/categories/${encodeURIComponent(key)}/restore`);
}
export async function fetchCategories(): Promise<CustomCategoryRow[]> {
  const { data } = await api.get<CustomCategoryRow[]>("/categories");
  return data;
}
export async function createCategory(
  name: string, costType: CostType = "variable",
): Promise<CustomCategoryRow> {
  const { data } = await api.post<CustomCategoryRow>("/categories", { name, cost_type: costType });
  return data;
}
/** 이름·고정비/변동비 중 준 것만 바꾼다. */
export async function updateCategory(
  key: string, patch: { name?: string; cost_type?: CostType },
): Promise<CustomCategoryRow> {
  const { data } = await api.patch<CustomCategoryRow>(
    `/categories/${encodeURIComponent(key)}`, patch,
  );
  return data;
}
/** 삭제하면 이 카테고리를 쓰던 거래는 자동 분류값으로 돌아가고 예산도 지워진다. */
export async function deleteCategory(key: string): Promise<void> {
  await api.delete(`/categories/${encodeURIComponent(key)}`);
}
/** 카테고리별 월 지출 추이. amounts는 months와 같은 순서·길이. 합이 큰 카테고리가 먼저. */
export type CategoryTrend = {
  months: string[];
  categories: { category: string; amounts: string[]; total: string }[];
};
export async function fetchCategoryTrend(lastN: number = 6): Promise<CategoryTrend> {
  const { data } = await api.get<CategoryTrend>(`/dashboard/category-trend?last_n=${lastN}`);
  return data;
}
export async function fetchByCostType(month: string): Promise<CostTypeBucket[]> {
  const { data } = await api.get<CostTypeBucket[]>(`/dashboard/by-cost-type?month=${month}`);
  return data;
}
export async function fetchInsight(month: string): Promise<InsightResponse | null> {
  const { data } = await api.get<InsightResponse | null>(`/insights?month=${month}`);
  return data;
}
export async function generateInsight(month: string, force = false): Promise<InsightResponse> {
  const { data } = await api.post<InsightResponse>(`/insights/generate?force=${force}`, { month });
  return data;
}
/** 사용자의 거래에 쓰인 결제수단과 붙여 둔 이름. */
export type PaymentMethodRow = { method: string; name: string | null; count: number };
export async function fetchPaymentMethods(): Promise<PaymentMethodRow[]> {
  const { data } = await api.get<PaymentMethodRow[]>("/transactions/payment-methods");
  return data;
}
/** method=null이면 사용자 지정을 지우고 자동값으로 되돌린다. */
export async function patchPaymentMethod(id: string, method: string | null): Promise<void> {
  await api.patch(`/transactions/${id}/payment-method`, { payment_method: method });
}
/** name이 비어 있으면 이름을 지운다. */
export async function putPaymentMethodName(method: string, name: string | null): Promise<void> {
  await api.put("/transactions/payment-methods/name", { method, name });
}
export type PaymentMethodBucket = {
  method: string; name: string | null; amount: string; count: number;
};
export async function fetchByPaymentMethod(month: string): Promise<PaymentMethodBucket[]> {
  const { data } = await api.get<PaymentMethodBucket[]>(
    `/dashboard/by-payment-method?month=${month}`,
  );
  return data;
}
export async function fetchTopMerchants(month: string, limit: number = 5): Promise<MerchantBucket[]> {
  const { data } = await api.get<MerchantBucket[]>(`/dashboard/top-merchants?month=${month}&limit=${limit}`);
  return data;
}

export type BudgetLevel = "ok" | "warn" | "over";
export type BudgetItem = {
  category: string;
  budget: string;
  spent: string;
  ratio: number;
  projected: string | null;
  level: BudgetLevel;
};
export type BudgetStatus = {
  month: string;
  is_current: boolean;
  days_elapsed: number;
  days_in_month: number;
  items: BudgetItem[];
};

export async function fetchBudgetStatus(month: string): Promise<BudgetStatus> {
  const { data } = await api.get<BudgetStatus>(`/budgets/status?month=${month}`);
  return data;
}
export async function putBudget(category: string, amount: number | null): Promise<void> {
  await api.put("/budgets", { category, amount });
}

export type ReportCategoryChange = {
  category: string;
  amount: string;
  prev_amount: string;
  diff: string;
};
export type MonthlyReport = {
  month: string | null;
  available_months: string[];
  summary: {
    spent: string;
    income: string;
    net_savings: string;
    savings_rate: number | null;
    transaction_count: number;
    prev_month: string;
    prev_spent: string;
    spent_diff_pct: number | null;
  } | null;
  top_categories: { category: string; amount: string; share: number }[];
  category_changes: { increased: ReportCategoryChange[]; decreased: ReportCategoryChange[] };
  budget: { total: number; kept: number; over: number; items: BudgetItem[] } | null;
  insight: { summary: string; highlights: InsightHighlight[]; generated_at: string } | null;
};

/** month 생략 시 서버가 기본 월(이번 달 이전 최근 데이터 월)을 고른다. */
export async function fetchMonthlyReport(month?: string): Promise<MonthlyReport> {
  const { data } = await api.get<MonthlyReport>(
    month ? `/reports/monthly?month=${month}` : "/reports/monthly",
  );
  return data;
}

export type ManualTransactionInput = {
  kind: "expense" | "income";
  txn_date: string;
  amount: number;
  merchant: string;
  category: string | null; // null = 자동(지출: 자동 분류, 수입: 월급·용돈으로 보이면 그것, 아니면 받은 돈)
  payment_method?: string | null; // 생략·null = 미지정
};

export async function createTransaction(input: ManualTransactionInput): Promise<TransactionRow> {
  const { data } = await api.post<TransactionRow>("/transactions", input);
  return data;
}

// --- 카드사 연결 (내역 자동 가져오기) ---

/** none 연결 안 됨 / connecting 연결 중 / connected 연결됨 / syncing 가져오는 중 */
export type ConnectionState = "none" | "connecting" | "connected" | "syncing";
export type ConnectionRow = {
  institution: string;
  name: string;
  state: ConnectionState;
  last_synced_at: string | null;
  last_inserted: number | null;
  last_skipped: number | null;
  /** 연결이 끝나는 시각(연결됨일 때만). 연결은 6시간만 유지되고, 지나면 다시 연결해야 한다. */
  expires_at: string | null;
  /** 카드사가 아이디·비밀번호를 거절한 연결 시도 수(연속). 연결에 성공하면 0. */
  login_failures: number;
  /** 마지막 연결 시도·가져오기가 실패했을 때의 오류. */
  error: { code: string; message: string } | null;
};
/** enabled=false면 서버에 조회 업체 키가 없다 — 연결 메뉴를 숨긴다. */
export type ConnectionsResponse = { enabled: boolean; connections: ConnectionRow[] };

export async function fetchConnections(): Promise<ConnectionsResponse> {
  const { data } = await api.get<ConnectionsResponse>("/connections");
  return data;
}

/** 연결을 시작만 한다(202). 결과는 fetchConnections로 상태를 다시 물어 확인한다. */
export async function connectInstitution(
  institution: string, loginId: string, password: string,
): Promise<void> {
  await api.post("/connections", { institution, login_id: loginId, password });
}

export async function disconnectInstitution(institution: string): Promise<void> {
  await api.delete(`/connections/${institution}`);
}

export async function startSync(): Promise<{ started: string[] }> {
  const { data } = await api.post<{ started: string[] }>("/connections/sync");
  return data;
}
