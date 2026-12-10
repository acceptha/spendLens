import { useEffect, useMemo, useRef, useState } from "react";
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
  type QueryKey,
} from "@tanstack/react-query";
import {
  fetchTransactions,
  fetchMonths,
  fetchSummary,
  fetchByCategory,
  fetchByDay,
  fetchCashflowByMonth,
  fetchCategoryTrend,
  fetchCategories,
  fetchBuiltinCategories,
  restoreCategory,
  type BuiltinCategoryRow,
  createCategory,
  updateCategory,
  deleteCategory,
  fetchByCostType,
  fetchByPaymentMethod,
  fetchPaymentMethods,
  patchPaymentMethod,
  putPaymentMethodName,
  fetchTopMerchants,
  fetchInsight,
  generateInsight,
  patchCategory,
  applyCategoryToMerchant,
  deleteTransaction,
  createTransaction,
  fetchBudgetStatus,
  fetchMonthlyReport,
  putBudget,
  api,
  fetchConnections,
  connectInstitution,
  disconnectInstitution,
  startSync,
  type ConnectionRow,
  type ManualTransactionInput,
  type TransactionRow,
} from "./api";
import { categoryNames, type CostType, type CustomCategory } from "./categories";

/** 거래 목록을 한 번에 몇 건씩 보여줄지 — "더 보기"가 이만큼씩 늘린다. */
export const TXN_PAGE_SIZE = 200;

export type TxnFilters = {
  month?: string;
  date?: string;
  paymentMethod?: string;
  category?: string[];
  search?: string;
  limit: number;
};

/** 쿼리 키 팩토리 — 무효화 일관성의 단일 출처. */
export const qk = {
  transactions: (filters: TxnFilters) => ["transactions", filters] as const,
  months: () => ["months"] as const,
  dashboard: {
    summary: (month: string) => ["dashboard", "summary", month] as const,
    byCategory: (month: string) => ["dashboard", "byCategory", month] as const,
    byDay: (month: string) => ["dashboard", "byDay", month] as const,
    cashflow: (lastN: number) => ["dashboard", "cashflow", lastN] as const,
    categoryTrend: (lastN: number) => ["dashboard", "categoryTrend", lastN] as const,
    topMerchants: (month: string, limit: number) =>
      ["dashboard", "topMerchants", month, limit] as const,
    byCostType: (month: string) => ["dashboard", "byCostType", month] as const,
    byPaymentMethod: (month: string) => ["dashboard", "byPaymentMethod", month] as const,
  },
  paymentMethods: () => ["paymentMethods"] as const,
  categories: () => ["categories"] as const,
  builtinCategories: () => ["categories", "builtin"] as const,
  insight: (month: string) => ["insight", month] as const,
  budget: (month: string) => ["budget", month] as const,
  report: (month: string | undefined) => ["report", month ?? "default"] as const,
  connections: () => ["connections"] as const,
};

// --- 읽기 훅 ---

export function useTransactions(filters: TxnFilters) {
  return useQuery({
    queryKey: qk.transactions(filters),
    queryFn: () => fetchTransactions(filters),
    placeholderData: keepPreviousData,
  });
}

/** 하루치 거래(달력에서 날짜를 눌렀을 때). 날짜가 없으면 요청하지 않는다. */
export function useDayTransactions(date: string | null) {
  const filters: TxnFilters = { date: date ?? "", limit: TXN_PAGE_SIZE };
  return useQuery({
    queryKey: qk.transactions(filters),
    queryFn: () => fetchTransactions(filters),
    enabled: !!date,
  });
}

export function useMonths() {
  return useQuery({ queryKey: qk.months(), queryFn: fetchMonths });
}

export function useSummary(month: string | undefined) {
  return useQuery({
    queryKey: qk.dashboard.summary(month ?? ""),
    queryFn: () => fetchSummary(month!),
    enabled: !!month,
    placeholderData: keepPreviousData,
  });
}

export function useByDay(month: string | undefined) {
  return useQuery({
    queryKey: qk.dashboard.byDay(month ?? ""),
    queryFn: () => fetchByDay(month!),
    enabled: !!month,
    placeholderData: keepPreviousData,
  });
}

export function useByCategory(month: string | undefined) {
  return useQuery({
    queryKey: qk.dashboard.byCategory(month ?? ""),
    queryFn: () => fetchByCategory(month!),
    enabled: !!month,
    placeholderData: keepPreviousData,
  });
}

export function useCashflow(lastN: number) {
  return useQuery({
    queryKey: qk.dashboard.cashflow(lastN),
    queryFn: () => fetchCashflowByMonth(lastN),
  });
}

export function useCategoryTrend(lastN: number) {
  return useQuery({
    queryKey: qk.dashboard.categoryTrend(lastN),
    queryFn: () => fetchCategoryTrend(lastN),
  });
}

const NO_CATEGORIES: CustomCategory[] = [];

/** 내가 추가한 카테고리. list는 추가한 순서, names는 키 → 이름(라벨 표시용). */
export function useCustomCategories() {
  const query = useQuery({
    queryKey: qk.categories(),
    queryFn: () => fetchCategories(),
    staleTime: 5 * 60 * 1000,
  });
  const list = query.data ?? NO_CATEGORIES;
  const names = useMemo(() => categoryNames(list), [list]);
  return { list, names, query };
}

const NO_BUILTIN: BuiltinCategoryRow[] = [];

/** 기본 카테고리의 삭제 여부·거래 수. hidden은 사용자가 삭제한 키 — 고르는 목록에서 뺀다. */
export function useBuiltinCategories() {
  const query = useQuery({
    queryKey: qk.builtinCategories(),
    queryFn: () => fetchBuiltinCategories(),
    staleTime: 5 * 60 * 1000,
  });
  const rows = query.data ?? NO_BUILTIN;
  const hidden = useMemo(() => rows.filter((r) => r.hidden).map((r) => r.key), [rows]);
  return { rows, hidden, query };
}

/** 카테고리 이름·고정비/변동비·존재 여부가 바뀌면 그것을 보여주는 화면 전부를 다시 받는다. */
function useInvalidateCategoryViews() {
  const qc = useQueryClient();
  return (alsoData: boolean) => {
    qc.invalidateQueries({ queryKey: qk.categories() });
    qc.invalidateQueries({ queryKey: ["insight"] });
    if (alsoData) {
      for (const key of ["transactions", "dashboard", "budget", "report"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
    }
  };
}

export function useCreateCategory() {
  const qc = useQueryClient();
  const invalidate = useInvalidateCategoryViews();
  return useMutation({
    mutationFn: ({ name, costType }: { name: string; costType?: CostType }) =>
      createCategory(name, costType),
    onSuccess: (row) => {
      // 만든 직후 거래에 지정해도 이름·색이 바로 보이도록 목록에 먼저 넣는다.
      qc.setQueryData<CustomCategory[]>(qk.categories(), (old) =>
        old && !old.some((c) => c.key === row.key) ? [...old, row] : old);
      invalidate(false);
    },
  });
}

/** 이름·고정비/변동비 변경. 고정비/변동비가 바뀌면 대시보드 집계도 달라진다. */
export function useUpdateCategory() {
  const invalidate = useInvalidateCategoryViews();
  return useMutation({
    mutationFn: ({ key, ...patch }: { key: string; name?: string; cost_type?: CostType }) =>
      updateCategory(key, patch),
    onSuccess: (_data, vars) => invalidate(vars.cost_type !== undefined),
  });
}

/** 삭제한 기본 카테고리 되살리기. 거래는 바뀌지 않는다. */
export function useRestoreCategory() {
  const invalidate = useInvalidateCategoryViews();
  return useMutation({
    mutationFn: (key: string) => restoreCategory(key),
    onSuccess: () => invalidate(false),
  });
}

/** 추가 카테고리 삭제 또는 기본 카테고리 삭제(키로 구분은 서버가 한다). */
export function useDeleteCategory() {
  const invalidate = useInvalidateCategoryViews();
  return useMutation({
    mutationFn: (key: string) => deleteCategory(key),
    // 거래의 카테고리·예산이 함께 바뀐다.
    onSuccess: () => invalidate(true),
  });
}

export function useTopMerchants(month: string | undefined, limit: number) {
  return useQuery({
    queryKey: qk.dashboard.topMerchants(month ?? "", limit),
    queryFn: () => fetchTopMerchants(month!, limit),
    enabled: !!month,
    placeholderData: keepPreviousData,
  });
}

export function useByPaymentMethod(month: string | undefined) {
  return useQuery({
    queryKey: qk.dashboard.byPaymentMethod(month ?? ""),
    queryFn: () => fetchByPaymentMethod(month!),
    enabled: !!month,
    placeholderData: keepPreviousData,
  });
}

/** 사용자의 결제수단 목록(거래에 쓰인 것)과 이름. */
export function usePaymentMethods() {
  return useQuery({ queryKey: qk.paymentMethods(), queryFn: fetchPaymentMethods });
}

export function useByCostType(month: string | undefined) {
  return useQuery({
    queryKey: qk.dashboard.byCostType(month ?? ""),
    queryFn: () => fetchByCostType(month!),
    enabled: !!month,
    placeholderData: keepPreviousData,
  });
}

export function useInsight(month: string | undefined) {
  return useQuery({
    queryKey: qk.insight(month ?? ""),
    queryFn: () => fetchInsight(month!),
    enabled: !!month,
  });
}

export function useBudgetStatus(month: string | undefined) {
  return useQuery({
    queryKey: qk.budget(month ?? ""),
    queryFn: () => fetchBudgetStatus(month!),
    enabled: !!month,
  });
}

export function useMonthlyReport(month: string | undefined) {
  return useQuery({ queryKey: qk.report(month), queryFn: () => fetchMonthlyReport(month) });
}

// --- mutation 훅 ---

/** 거래가 바뀌면 그 거래에서 파생되는 모든 화면 데이터를 무효화한다.
 *  (인사이트는 서버가 DB 트리거로 해당 월 캐시를 지우므로 다시 조회해야 "생성" 상태가 된다.)
 *  months: 거래가 추가·삭제돼 월 목록이 달라질 수 있을 때 true. */
export function invalidateTxnDerived(
  qc: ReturnType<typeof useQueryClient>,
  { months = false }: { months?: boolean } = {},
): void {
  const keys = ["transactions", "dashboard", "insight", "budget", "report", "paymentMethods"];
  if (months) keys.push("months");
  for (const key of keys) qc.invalidateQueries({ queryKey: [key] });
}

const CATEGORY_MUTATION_KEY = ["override-category"] as const;

type TxnSnapshot = [QueryKey, TransactionRow[] | undefined][];

/** transactions 캐시의 모든 엔트리에서 한 row를 patch. 스냅샷을 반환. */
export function patchTxnCaches(
  qc: ReturnType<typeof useQueryClient>,
  id: string,
  patch: Partial<TransactionRow>,
): TxnSnapshot {
  const snapshots = qc.getQueriesData<TransactionRow[]>({ queryKey: ["transactions"] });
  for (const [key, rows] of snapshots) {
    if (!rows) continue;
    qc.setQueryData<TransactionRow[]>(
      key,
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }
  return snapshots;
}

export function rollbackTxnCaches(
  qc: ReturnType<typeof useQueryClient>,
  snapshots: TxnSnapshot | undefined,
): void {
  snapshots?.forEach(([key, rows]) => qc.setQueryData(key, rows));
}

export function useCategoryOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: CATEGORY_MUTATION_KEY,
    mutationFn: ({ id, category }: { id: string; category: string }) =>
      patchCategory(id, category),
    onMutate: async ({ id, category }) => {
      await qc.cancelQueries({ queryKey: ["transactions"] });
      const snapshots = patchTxnCaches(qc, id, {
        user_category_override: category,
        effective_category: category,
      });
      return { snapshots };
    },
    onError: (_err, _vars, context) => {
      rollbackTxnCaches(qc, context?.snapshots);
    },
    onSettled: () => {
      // 경합 가드: 마지막으로 settle되는 mutation만 무효화 (진행 중 낙관적 상태 보존)
      if (qc.isMutating({ mutationKey: CATEGORY_MUTATION_KEY }) === 1) {
        invalidateTxnDerived(qc);
      }
    },
  });
}

const PAYMENT_MUTATION_KEY = ["override-payment-method"] as const;

/** 거래의 결제수단 지정. method=null이면 자동값으로 되돌린다(자동값은 서버만 알므로 재조회로 반영). */
export function usePaymentMethodOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: PAYMENT_MUTATION_KEY,
    mutationFn: ({ id, method }: { id: string; method: string | null }) =>
      patchPaymentMethod(id, method),
    onMutate: async ({ id, method }) => {
      await qc.cancelQueries({ queryKey: ["transactions"] });
      const patch: Partial<TransactionRow> = { payment_method_override: method };
      if (method !== null) patch.payment_method = method;
      return { snapshots: patchTxnCaches(qc, id, patch) };
    },
    onError: (_err, _vars, context) => {
      rollbackTxnCaches(qc, context?.snapshots);
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: PAYMENT_MUTATION_KEY }) === 1) {
        invalidateTxnDerived(qc);
      }
    },
  });
}

/** 결제수단(카드)에 이름 붙이기. 이름은 목록·칩·대시보드에 모두 쓰인다. */
export function useSavePaymentMethodName() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method, name }: { method: string; name: string | null }) =>
      putPaymentMethodName(method, name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.paymentMethods() });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useApplyToMerchant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => applyCategoryToMerchant(id),
    onSuccess: () => {
      invalidateTxnDerived(qc);
    },
  });
}

export function useCreateTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ManualTransactionInput) => createTransaction(input),
    onSuccess: () => {
      // 새 거래는 월 목록·모든 집계에 영향.
      invalidateTxnDerived(qc, { months: true });
    },
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteTransaction(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["transactions"] });
      const snapshots = qc.getQueriesData<TransactionRow[]>({ queryKey: ["transactions"] });
      for (const [key, rows] of snapshots) {
        if (rows) qc.setQueryData<TransactionRow[]>(key, rows.filter((r) => r.id !== id));
      }
      return { snapshots };
    },
    onError: (_err, _id, context) => {
      rollbackTxnCaches(qc, context?.snapshots);
    },
    onSettled: () => {
      // 삭제는 월 목록·집계·인사이트 모두에 영향.
      invalidateTxnDerived(qc, { months: true });
    },
  });
}

export function useSaveBudget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ category, amount }: { category: string; amount: number | null }) =>
      putBudget(category, amount),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["budget"] });
      qc.invalidateQueries({ queryKey: ["report"] });
    },
  });
}

export type UploadResult = { uploaded: number; skipped: number };

/** 명세서 업로드. `progress`는 파일 전송 진행률(0~1) — 전송 전이나 진행률을 알 수 없으면 null.
 *  전송이 끝난 뒤(1)에도 서버가 파싱·분류·저장을 마칠 때까지 isPending은 true다. */
export function useUploadStatement() {
  const qc = useQueryClient();
  const [progress, setProgress] = useState<number | null>(null);
  const mutation = useMutation({
    mutationFn: async (file: File): Promise<UploadResult> => {
      const fd = new FormData();
      fd.append("file", file);
      setProgress(null);
      const { data } = await api.post<UploadResult>("/transactions/upload", fd, {
        onUploadProgress: (e) => setProgress(e.total ? e.loaded / e.total : null),
      });
      return data;
    },
    onSettled: () => setProgress(null),
    onSuccess: () => {
      // 업로드는 어느 월/카테고리에 떨어질지 모르므로 관련 캐시 전체 무효화.
      invalidateTxnDerived(qc, { months: true });
    },
  });
  return { ...mutation, progress };
}

export function useGenerateInsight() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ month, force }: { month: string; force: boolean }) =>
      generateInsight(month, force),
    onSuccess: async (data, { month }) => {
      // 진행 중이던 useInsight fetch가 늦게 도착해 방금 결과를 덮지 않도록 cancel 후 직접 기록.
      await qc.cancelQueries({ queryKey: qk.insight(month) });
      qc.setQueryData(qk.insight(month), data);
      // 결산(report)은 저장된 인사이트를 함께 싣는다 → 다시 조회.
      qc.invalidateQueries({ queryKey: ["report"] });
    },
  });
}

// --- 카드사 연결 ---

const CONNECTION_POLL_MS = 2000;

function isBusy(c: ConnectionRow): boolean {
  return c.state === "connecting" || c.state === "syncing";
}

/** 카드사 연결 상태. 연결·가져오기는 서버가 백그라운드로 하므로, 진행 중인 카드사가 있는 동안
 *  2초마다 다시 묻는다. 진행 중이던 카드사가 끝나면 거래 관련 캐시를 무효화하고
 *  `onFinished`에 끝난 카드사들을 넘긴다(성공·실패는 각 행의 error로 구분). */
export function useConnections(onFinished?: (finished: ConnectionRow[]) => void) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: qk.connections(),
    queryFn: fetchConnections,
    refetchInterval: (q) => (q.state.data?.connections.some(isBusy) ? CONNECTION_POLL_MS : false),
  });
  const connections = useMemo(() => query.data?.connections ?? [], [query.data]);
  const wasBusy = useRef<Set<string>>(new Set());
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  useEffect(() => {
    const finished = connections.filter((c) => !isBusy(c) && wasBusy.current.has(c.institution));
    wasBusy.current = new Set(connections.filter(isBusy).map((c) => c.institution));
    if (finished.length === 0) return;
    invalidateTxnDerived(qc, { months: true });
    onFinishedRef.current?.(finished);
  }, [connections, qc]);

  return {
    enabled: query.data?.enabled ?? false,
    connections,
    connected: connections.some((c) => c.state === "connected" || c.state === "syncing"),
    busy: connections.some(isBusy),
  };
}

export function useConnectInstitution() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { institution: string; loginId: string; password: string }) =>
      connectInstitution(v.institution, v.loginId, v.password),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.connections() }),
  });
}

export function useDisconnectInstitution() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (institution: string) => disconnectInstitution(institution),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.connections() }),
  });
}

export function useStartSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => startSync(),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.connections() }),
  });
}
