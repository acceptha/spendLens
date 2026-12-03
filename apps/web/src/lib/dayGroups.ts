import type { TransactionRow } from "./api";

/** 지출 집계에서 빠지는 카테고리 — 서버 NON_SPENDING_CATEGORIES와 동일. */
const NON_SPENDING = ["transfer", "savings"];

export type DayGroup = {
  date: string;
  items: TransactionRow[];
  /** 그날 지출(취소 상계, 이체·저축 제외) — 서버 SPEND_SQL과 같은 기준. */
  expense: number;
  /** 그날 수입(이체 제외) — 서버 INCOME_SQL과 같은 기준. */
  income: number;
};

/** 수입 행인가(돈이 들어옴). 취소 행은 음수지만 수입이 아니라 지출 차감이다. */
export function isIncome(t: TransactionRow): boolean {
  return Number(t.amount) < 0 && !t.is_canceled;
}

/** 거래를 날짜별로 묶는다. 입력 순서를 유지하므로 최신순 목록이면 그룹도 최신순. */
export function groupByDay(items: TransactionRow[]): DayGroup[] {
  const groups: DayGroup[] = [];
  const byDate = new Map<string, DayGroup>();
  for (const t of items) {
    let g = byDate.get(t.txn_date);
    if (!g) {
      g = { date: t.txn_date, items: [], expense: 0, income: 0 };
      byDate.set(t.txn_date, g);
      groups.push(g);
    }
    g.items.push(t);
    const amount = Number(t.amount);
    if ((amount > 0 || t.is_canceled) && !NON_SPENDING.includes(t.effective_category)) {
      g.expense += amount;
    }
    if (isIncome(t) && t.effective_category !== "transfer") {
      g.income += -amount;
    }
  }
  return groups;
}
