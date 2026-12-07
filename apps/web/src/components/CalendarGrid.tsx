import type { DayBucket } from "../lib/api";
import { formatCompactAmount } from "../lib/format";
import { calendarWeeks } from "../lib/month";

type Props = {
  /** YYYY-MM */
  month: string;
  days: DayBucket[];
  /** YYYY-MM-DD — 오늘 표시용 */
  today: string;
  selected: string | null;
  onSelect: (date: string) => void;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function dayLabel(date: string, bucket: DayBucket | undefined, isToday: boolean): string {
  const parts = [`${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`];
  if (isToday) parts.push("오늘");
  if (!bucket) {
    parts.push("거래 없음");
  } else {
    parts.push(`지출 ${Number(bucket.expense).toLocaleString()}원`);
    if (Number(bucket.income) > 0) {
      const net = Number(bucket.income) - Number(bucket.expense);
      parts.push(`수입 ${Number(bucket.income).toLocaleString()}원`);
      parts.push(`합계 ${net < 0 ? "−" : "+"}${Math.abs(net).toLocaleString()}원`);
    }
  }
  return parts.join(", ");
}

/** 부호를 붙인 금액. 좁은 화면은 줄인 금액(265만), 넓은 화면은 전체 금액.
 *  정확한 값은 버튼의 aria-label에 있다. positive는 "들어온 돈"이라는 뜻(+), 아니면 나간 돈(−). */
function Amount({ value, positive }: { value: number; positive: boolean }) {
  const sign = positive ? "+" : "−";
  const abs = Math.abs(value);
  return (
    <>
      <span className="sm:hidden">{sign}{formatCompactAmount(abs)}</span>
      <span className="hidden sm:inline">{sign}{abs.toLocaleString()}</span>
    </>
  );
}

export function CalendarGrid({ month, days, today, selected, onSelect }: Props) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const weeks = calendarWeeks(month);

  return (
    <div className="rounded-lg border border-line bg-surface-raised p-2 sm:p-3">
      <div className="grid grid-cols-7 pb-1">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1 text-center text-xs text-label-alt">{w}</div>
        ))}
      </div>
      {weeks.map((week, wi) => (
        <div key={wi} className="grid grid-cols-7">
          {week.map((cell, di) => {
            if (!cell) {
              return <div key={di} className="min-h-[4.5rem] sm:min-h-24" />;
            }
            const bucket = byDate.get(cell.date);
            const isToday = cell.date === today;
            const isSelected = cell.date === selected;
            const expense = bucket ? Number(bucket.expense) : 0;
            const income = bucket ? Number(bucket.income) : 0;
            return (
              <button
                key={di}
                type="button"
                onClick={() => onSelect(cell.date)}
                aria-label={dayLabel(cell.date, bucket, isToday)}
                aria-pressed={isSelected}
                aria-current={isToday ? "date" : undefined}
                className={`min-h-[4.5rem] sm:min-h-24 min-w-0 p-1 flex flex-col items-center rounded hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-label ${
                  isSelected ? "bg-primary-surface" : ""
                }`}
              >
                <span
                  // 고른 날은 채운 동그라미, 오늘은 테두리 동그라미.
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs sm:text-sm ${
                    isSelected
                      ? "bg-primary text-primary-on font-bold"
                      : isToday
                        ? "border border-primary text-primary-label font-bold"
                        : "text-label-neutral"
                  }`}
                >
                  {cell.day}
                </span>
                <span className="mt-0.5 w-full text-center text-[10px] sm:text-xs leading-4 tabular-nums whitespace-nowrap">
                  {/* 색만으로 구분하지 않도록 수입은 +, 지출은 −를 붙인다. */}
                  {income > 0 && (
                    <span className="block font-medium text-primary-label">
                      <Amount value={income} positive />
                    </span>
                  )}
                  {expense !== 0 && (
                    // 환불만 있는 날은 지출이 음수 — 돌려받은 돈이라 +로 보여준다.
                    <span className="block text-label-neutral">
                      <Amount value={expense} positive={expense < 0} />
                    </span>
                  )}
                  {income > 0 && expense !== 0 && (
                    <span className="block text-label-alt">
                      <Amount value={income - expense} positive={income - expense >= 0} />
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
