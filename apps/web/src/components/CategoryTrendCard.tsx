import { useState } from "react";
import { Card, LineChart, Title } from "@tremor/react";
import { categoryLabel } from "../lib/categories";
import { formatWon } from "../lib/format";
import { useCategoryTrend, useCustomCategories } from "../lib/queries";

// 데이터 표현 색(Tremor) — 카테고리 순서(합이 큰 순)대로 고정 배정해, 선택을 바꿔도 색이 유지된다.
const COLORS = [
  "cyan", "amber", "rose", "lime", "violet", "orange", "blue", "fuchsia", "emerald", "indigo",
  "yellow", "pink", "teal", "sky", "purple", "green", "red", "slate", "gray",
];
const DEFAULT_SELECTED = 3;
const MAX_SELECTED = 6;

/** 대시보드: 카테고리를 골라 최근 몇 달의 월별 지출을 본다. */
export function CategoryTrendCard({ lastN = 6 }: { lastN?: number }) {
  const query = useCategoryTrend(lastN);
  const { names } = useCustomCategories();
  // 고르기 전엔 null → 합이 큰 상위 카테고리를 따른다(파생값).
  const [picked, setPicked] = useState<string[] | null>(null);

  const months = query.data?.months ?? [];
  const series = query.data?.categories ?? [];
  const selected = (picked ?? series.slice(0, DEFAULT_SELECTED).map((s) => s.category))
    .filter((c) => series.some((s) => s.category === c));
  const shown = series.filter((s) => selected.includes(s.category));
  const full = selected.length >= MAX_SELECTED;

  function toggle(category: string) {
    setPicked(
      selected.includes(category)
        ? selected.filter((c) => c !== category)
        : [...selected, category],
    );
  }

  return (
    <Card>
      <Title>카테고리별 추이</Title>
      <p className="text-xs text-label-alt mt-1">
        {`카테고리를 골라 월별 지출을 비교합니다(최대 ${MAX_SELECTED}개). 취소는 차감, 이체·저축은 제외.`}
      </p>
      {query.isError ? (
        <p className="mt-3 text-sm text-negative">추이를 불러오지 못했습니다.</p>
      ) : series.length === 0 ? (
        <p className="mt-3 text-sm text-label-alt">{query.isLoading ? "로딩…" : "데이터 없음"}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="추이를 볼 카테고리">
            {series.map((s) => {
              const on = selected.includes(s.category);
              return (
                <button
                  key={s.category}
                  type="button"
                  aria-pressed={on}
                  disabled={!on && full}
                  onClick={() => toggle(s.category)}
                  className={`text-xs px-2 py-1 rounded border disabled:opacity-50 ${
                    on
                      ? "border-primary text-primary-label bg-surface-raised"
                      : "border-line text-label-alt hover:border-line-emphasis hover:text-label-strong"
                  }`}
                >
                  {on ? "✓ " : ""}{categoryLabel(s.category, names)}
                </button>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <p className="mt-4 text-sm text-label-alt">카테고리를 하나 이상 고르세요.</p>
          ) : (
            <>
              <LineChart
                className="mt-4"
                data={months.map((m, i) => ({
                  month: m,
                  ...Object.fromEntries(
                    shown.map((s) => [categoryLabel(s.category, names), Number(s.amounts[i])]),
                  ),
                }))}
                index="month"
                categories={shown.map((s) => categoryLabel(s.category, names))}
                colors={shown.map((s) => COLORS[series.indexOf(s) % COLORS.length])}
                valueFormatter={formatWon}
                yAxisWidth={88}
                intervalType="preserveStartEnd"
              />
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm tabular-nums" aria-label="카테고리별 월 지출">
                  <thead className="text-xs text-label-alt">
                    <tr>
                      <th scope="col" className="py-1 pr-3 text-left font-normal whitespace-nowrap">카테고리</th>
                      {months.map((m) => (
                        <th key={m} scope="col" className="py-1 px-2 text-right font-normal whitespace-nowrap">
                          {m}
                        </th>
                      ))}
                      <th scope="col" className="py-1 pl-2 text-right font-normal">합계</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((s) => (
                      <tr key={s.category} className="border-t border-line">
                        <th scope="row" className="py-1.5 pr-3 text-left font-normal text-label-strong whitespace-nowrap">
                          {categoryLabel(s.category, names)}
                        </th>
                        {s.amounts.map((a, i) => (
                          <td key={months[i]} className="py-1.5 px-2 text-right text-label-neutral whitespace-nowrap">
                            {formatWon(a)}
                          </td>
                        ))}
                        <td className="py-1.5 pl-2 text-right text-label-strong whitespace-nowrap">
                          {formatWon(s.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
}
