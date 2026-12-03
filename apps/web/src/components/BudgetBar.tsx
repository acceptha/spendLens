import type { BudgetItem, BudgetLevel } from "../lib/api";
import { budgetLabel, type CategoryNames } from "../lib/categories";
import { formatWon } from "../lib/format";

const BAR: Record<BudgetLevel, string> = {
  ok: "bg-positive-fill",
  warn: "bg-cautionary-fill",
  over: "bg-negative-fill",
};
const BADGE: Record<BudgetLevel, string | null> = { ok: null, warn: "주의", over: "초과" };

export function BudgetBar({ item, names }: { item: BudgetItem; names?: CategoryNames }) {
  const pct = Math.round(item.ratio * 100);
  const badge = BADGE[item.level];
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 min-w-0">
          <span className="text-label">{budgetLabel(item.category, names)}</span>
          {badge && (
            <span className={`text-xs px-1.5 rounded ${
              item.level === "over" ? "bg-negative-surface/60 text-negative-on" : "bg-cautionary-surface/60 text-cautionary-on"
            }`}>{badge}</span>
          )}
        </span>
        <span className="text-label-neutral whitespace-nowrap">
          <span>{`${formatWon(item.spent)} / ${formatWon(item.budget)}`}</span>
          <span className="ml-2 text-label-alt">{`${pct}%`}</span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${budgetLabel(item.category, names)} 예산 사용률`}
        className="h-2 rounded bg-surface-hover overflow-hidden"
      >
        <div className={`h-full ${BAR[item.level]}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      {item.projected !== null && (
        <p className="text-xs text-label-alt">{`이 속도면 월말 ${formatWon(item.projected)} 예상`}</p>
      )}
    </div>
  );
}
