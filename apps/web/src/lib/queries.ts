import { useState } from "react";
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
  fetchByEssential,
  fetchTopMerchants,
  fetchInsight,
  generateInsight,
  patchCategory,
  applyCategoryToMerchant,
  patchEssential,
  deleteTransaction,
  createTransaction,
  fetchBudgetStatus,
  fetchMonthlyReport,
  putBudget,
  api,
  type ManualTransactionInput,
  type TransactionRow,
} from "./api";

/** 거래 목록을 한 번에 몇 건씩 보여줄지 — "더 보기"가 이만큼씩 늘린다. */
export const TXN_PAGE_SIZE = 200;

export type TxnFilters = {
  month?: string;
  date?: string;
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
    topMerchants: (month: string, limit: number) =>
      ["dashboard", "topMerchants", month, limit] as const,
    byEssential: (month: string) => ["dashboard", "byEssential", month] as const,
  },
  insight: (month: string) => ["insight", month] as const,
  budget: (month: string) => ["budget", month] as const,
  report: (month: string | undefined) => ["report", month ?? "default"] as const,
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

export function useTopMerchants(month: string | undefined, limit: number) {
  return useQuery({
    queryKey: qk.dashboard.topMerchants(month ?? "", limit),
    queryFn: () => fetchTopMerchants(month!, limit),
    enabled: !!month,
    placeholderData: keepPreviousData,
  });
}

export function useByEssential(month: string | undefined) {
  return useQuery({
    queryKey: qk.dashboard.byEssential(month ?? ""),
    queryFn: () => fetchByEssential(month!),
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
  const keys = ["transactions", "dashboard", "insight", "budget", "report"];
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

const ESSENTIAL_MUTATION_KEY = ["override-essential"] as const;

export function useEssentialOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ESSENTIAL_MUTATION_KEY,
    mutationFn: ({ id, essentialOverride }: { id: string; essentialOverride: boolean | null }) =>
      patchEssential(id, essentialOverride),
    onMutate: async ({ id, essentialOverride }) => {
      await qc.cancelQueries({ queryKey: ["transactions"] });
      const snapshots = patchTxnCaches(qc, id, { essential_override: essentialOverride });
      return { snapshots };
    },
    onError: (_err, _vars, context) => {
      rollbackTxnCaches(qc, context?.snapshots);
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ESSENTIAL_MUTATION_KEY }) === 1) {
        invalidateTxnDerived(qc);
      }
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
