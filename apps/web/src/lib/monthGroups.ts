import type { TransactionRow } from "./api";

import { EXCLUDED_CATEGORIES } from "./categories";

/** 지출·수입 합계에서 빠지는 카테고리(카드대금·내 계좌 이체) — 서버 NON_SPENDING_CATEGORIES와 동일. */
const NON_SPENDING = EXCLUDED_CATEGORIES;

export type MonthGroup = {
  /** "2026-12" */
  month: string;
  items: TransactionRow[];
  /** 그 달 지출(취소 상계, 카드대금·내 계좌 이체 제외) — 서버 SPEND_SQL과 같은 기준. */
  expense: number;
  /** 그 달 수입(카드대금·내 계좌 이체 제외) — 서버 INCOME_SQL과 같은 기준. */
  income: number;
};

/** 수입 행인가(돈이 들어옴). 취소 행은 음수지만 수입이 아니라 지출 차감이다. */
export function isIncome(t: TransactionRow): boolean {
  return Number(t.amount) < 0 && !t.is_canceled;
}

export type DayGroup = {
  /** "2026-12-03" */
  date: string;
  items: TransactionRow[];
  /** 그날 지출·수입 — 월 합계와 같은 기준. */
  expense: number;
  income: number;
};

type Sums = { items: TransactionRow[]; expense: number; income: number };

function add(g: Sums, t: TransactionRow) {
  g.items.push(t);
  const amount = Number(t.amount);
  if ((amount > 0 || t.is_canceled) && !NON_SPENDING.includes(t.effective_category)) {
    g.expense += amount;
  }
  if (isIncome(t) && !NON_SPENDING.includes(t.effective_category)) {
    g.income += -amount;
  }
}

/** 거래를 월별로 묶는다. 입력 순서를 유지하므로 최신순 목록이면 그룹도 최신순.
 *  합계는 넘겨받은 거래만 더한다 — 필터가 걸려 있으면 필터된 거래 기준. */
export function groupByMonth(items: TransactionRow[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  const byMonth = new Map<string, MonthGroup>();
  for (const t of items) {
    const month = t.txn_date.slice(0, 7);
    let g = byMonth.get(month);
    if (!g) {
      g = { month, items: [], expense: 0, income: 0 };
      byMonth.set(month, g);
      groups.push(g);
    }
    add(g, t);
  }
  return groups;
}

/** 거래를 날짜별로 묶는다. 입력 순서를 유지한다. */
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
    add(g, t);
  }
  return groups;
}
