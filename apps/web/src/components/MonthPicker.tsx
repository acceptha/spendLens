import { useEffect, useRef, useState } from "react";
import { currentMonthKST } from "../lib/month";
import { Button } from "./ui/Button";

type Props = {
  /** 지금 보고 있는 달, YYYY-MM */
  month: string;
  /** 거래가 있는 달(YYYY-MM) — 점으로 표시한다. */
  monthsWithData?: string[];
  onSelect: (month: string) => void;
};

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

function monthTitle(month: string): string {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;
}

/** 달력 제목 겸 달 고르기. 제목을 누르면 연도를 넘기고 월을 골라 그 달로 바로 간다. */
export function MonthPicker({ month, monthsWithData = [], onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => Number(month.slice(0, 4)));
  const ref = useRef<HTMLDivElement>(null);
  const thisMonth = currentMonthKST();

  useEffect(() => {
    if (!open) return;
    function onMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    // 열 때마다 지금 보고 있는 달의 연도에서 시작한다.
    if (!open) setYear(Number(month.slice(0, 4)));
    setOpen((v) => !v);
  }

  function pick(next: string) {
    setOpen(false);
    if (next !== month) onSelect(next);
  }

  return (
    <div ref={ref} className="relative">
      <h2 className="text-xl sm:text-2xl" aria-live="polite">
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="inline-flex min-h-11 items-center rounded px-3 font-bold text-label-strong hover:bg-surface-hover"
        >
          {monthTitle(month)}
          <span aria-hidden="true" className="ml-1.5 text-sm text-label-alt">▾</span>
        </button>
      </h2>
      {open && (
        <div
          role="dialog"
          aria-label="달 고르기"
          className="absolute left-1/2 top-full z-10 mt-1 w-64 -translate-x-1/2 rounded-lg border border-line bg-surface-raised p-3 shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <Button variant="text" type="button" onClick={() => setYear((y) => y - 1)} aria-label="이전 해" className="px-2">
              <span aria-hidden="true" className="text-xl leading-6">‹</span>
            </Button>
            <span className="text-sm text-label-strong" aria-live="polite">{year}년</span>
            <Button variant="text" type="button" onClick={() => setYear((y) => y + 1)} aria-label="다음 해" className="px-2">
              <span aria-hidden="true" className="text-xl leading-6">›</span>
            </Button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {MONTHS.map((m) => {
              const value = `${year}-${String(m).padStart(2, "0")}`;
              const isCurrent = value === month;
              const hasData = monthsWithData.includes(value);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => pick(value)}
                  aria-label={`${year}년 ${m}월${hasData ? ", 거래 있음" : ""}`}
                  aria-pressed={isCurrent}
                  className={`relative rounded py-2 text-sm hover:bg-surface-hover ${
                    isCurrent
                      ? "bg-primary text-primary-on hover:bg-primary-strong"
                      : hasData ? "text-label" : "text-label-alt"
                  }`}
                >
                  {m}월
                  {hasData && (
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${
                        isCurrent ? "bg-primary-on" : "bg-primary-label"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
            <span className="text-[11px] text-label-alt">점: 거래가 있는 달</span>
            <Button variant="text" size="xs" type="button" onClick={() => pick(thisMonth)}>
              이번 달
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
