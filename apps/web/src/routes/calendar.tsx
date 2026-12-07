import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { CalendarGrid } from "../components/CalendarGrid";
import { MonthPicker } from "../components/MonthPicker";
import { TransactionList } from "../components/TransactionList";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { formatWon } from "../lib/format";
import { currentMonthKST, shiftMonth, todayKST } from "../lib/month";
import {
  useByDay, useCustomCategories, useDayTransactions, useMonths, useSummary,
} from "../lib/queries";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function dateTitle(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}월 ${d}일 (${weekday})`;
}

export function CalendarPage() {
  const monthsQuery = useMonths();
  // 사용자가 고르기 전엔 거래가 있는 가장 최근 달(없으면 이번 달)을 따른다 — 대시보드와 같은 기준.
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const month = selectedMonth ?? monthsQuery.data?.[0] ?? currentMonthKST();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const byDayQ = useByDay(monthsQuery.isLoading ? undefined : month);
  const summaryQ = useSummary(monthsQuery.isLoading ? undefined : month);
  const dayTxnsQ = useDayTransactions(selectedDate);
  const customCategories = useCustomCategories().list;

  function goTo(next: string) {
    setSelectedMonth(next);
    setSelectedDate(null);
  }

  function move(delta: number) {
    goTo(shiftMonth(month, delta));
  }

  const days = byDayQ.data ?? [];
  const summary = summaryQ.data;
  const income = Number(summary?.income_total ?? 0);
  const expense = Number(summary?.total_amount ?? 0);
  const isLoading = monthsQuery.isLoading || byDayQ.isLoading;
  const isError = monthsQuery.isError || byDayQ.isError || summaryQ.isError;
  const dayTxns = dayTxnsQ.data ?? [];

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="text" size="lg" onClick={() => move(-1)} aria-label="이전 달" className="flex h-11 w-11 items-center justify-center rounded hover:bg-surface-hover">
          <ChevronLeft aria-hidden="true" className="h-6 w-6" />
        </Button>
        <MonthPicker month={month} monthsWithData={monthsQuery.data} onSelect={goTo} />
        <Button variant="text" size="lg" onClick={() => move(1)} aria-label="다음 달" className="flex h-11 w-11 items-center justify-center rounded hover:bg-surface-hover">
          <ChevronRight aria-hidden="true" className="h-6 w-6" />
        </Button>
      </div>

      {isError && <Alert>달력 데이터를 불러오는 중 오류가 발생했습니다.</Alert>}

      <dl className="grid grid-cols-3 rounded-lg border border-line bg-surface-raised px-2 py-1">
        <div className="p-2 sm:p-3">
          <dt className="text-xs text-label-alt">수입</dt>
          <dd className="text-sm sm:text-base font-bold text-primary-label tabular-nums whitespace-nowrap">
            {formatWon(income)}
          </dd>
        </div>
        <div className="p-2 sm:p-3">
          <dt className="text-xs text-label-alt">지출</dt>
          <dd className="text-sm sm:text-base font-bold text-label-strong tabular-nums whitespace-nowrap">
            {formatWon(expense)}
          </dd>
        </div>
        <div className="p-2 sm:p-3">
          <dt className="text-xs text-label-alt">합계</dt>
          <dd className="text-sm sm:text-base font-bold text-label-strong tabular-nums whitespace-nowrap">
            {formatWon(income - expense)}
          </dd>
        </div>
      </dl>

      {isLoading ? (
        <p className="text-label-alt text-sm">로딩…</p>
      ) : (
        <div className={byDayQ.isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <CalendarGrid
            month={month}
            days={byDayQ.isPlaceholderData ? [] : days}
            today={todayKST()}
            selected={selectedDate}
            onSelect={setSelectedDate}
          />
        </div>
      )}

      <section aria-label="선택한 날짜의 거래">
        {selectedDate === null ? (
          <p className="text-sm text-label-alt">날짜를 누르면 그날 거래가 보입니다.</p>
        ) : (
          <>
            <h3 className="text-sm font-medium text-label-alt mb-2">{dateTitle(selectedDate)}</h3>
            {dayTxnsQ.isError ? (
              <Alert>거래를 불러오는 중 오류가 발생했습니다.</Alert>
            ) : dayTxnsQ.isPending ? (
              <p className="text-label-alt text-sm">로딩…</p>
            ) : dayTxns.length === 0 ? (
              <p className="text-sm text-label-alt">이 날은 거래가 없습니다.</p>
            ) : (
              <TransactionList items={dayTxns} monthHeaders={false} customCategories={customCategories} />
            )}
          </>
        )}
      </section>
    </div>
  );
}
