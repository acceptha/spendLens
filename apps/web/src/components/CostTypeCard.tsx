import { Link } from "react-router-dom";
import { Card, Title } from "@tremor/react";
import type { CostTypeBucket } from "../lib/api";
import {
  categoryLabel, COST_TYPE_LABELS, type CategoryNames, type CostType, type CustomCategory,
} from "../lib/categories";
import { formatWon } from "../lib/format";
import { CategoryDot } from "./CategoryDot";

const HINTS: Record<CostType, string> = {
  fixed: "매달 비슷하게 나가는 지출",
  variable: "쓰는 만큼 달라지는 지출",
};

/** 대시보드: 고정비·변동비 합계와 그 안의 카테고리별 지출. 카테고리를 누르면 해당 거래로 이동. */
export function CostTypeCard({ data, names, custom }: {
  data: CostTypeBucket[];
  names?: CategoryNames;
  custom?: CustomCategory[];
}) {
  const total = data.reduce((sum, b) => sum + Math.max(Number(b.amount), 0), 0);

  return (
    <Card>
      <Title>고정비 · 변동비</Title>
      <p className="text-xs text-label-alt mt-1">카테고리를 클릭하면 해당 거래로 이동합니다.</p>
      <div className="mt-3 space-y-5">
        {data.map((bucket) => {
          const name = COST_TYPE_LABELS[bucket.cost_type];
          const hint = HINTS[bucket.cost_type];
          const share = total > 0 ? Math.round((Math.max(Number(bucket.amount), 0) / total) * 100) : 0;
          return (
            <section key={bucket.cost_type} aria-label={name}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-medium text-label-strong">
                  {name}
                  <span className="ml-2 text-xs font-normal text-label-alt">{hint}</span>
                </h3>
                <span className="whitespace-nowrap tabular-nums text-label-strong">
                  {formatWon(bucket.amount)}
                  <span className="ml-2 text-xs text-label-alt">{share}%</span>
                </span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-surface-hover" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
              </div>
              <ul className="mt-2 space-y-1 text-sm text-label-neutral">
                {bucket.categories.length === 0 ? (
                  <li className="text-label-alt">데이터 없음</li>
                ) : (
                  bucket.categories.map((c) => (
                    <li key={c.category}>
                      <Link
                        to={`/app?category=${encodeURIComponent(c.category)}`}
                        className="flex items-baseline justify-between gap-3 hover:text-label-strong"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <CategoryDot category={c.category} custom={custom} />
                          <span className="break-words">{categoryLabel(c.category, names)}</span>
                        </span>
                        <span className="whitespace-nowrap tabular-nums">
                          {formatWon(c.amount)}
                          <span className="ml-2 text-xs text-label-alt">{c.count}건</span>
                        </span>
                      </Link>
                    </li>
                  ))
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </Card>
  );
}
