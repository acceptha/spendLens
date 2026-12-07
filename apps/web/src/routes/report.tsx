import { Link, useSearchParams } from "react-router-dom";
import { BudgetBar } from "../components/BudgetBar";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { ErrorText } from "../components/ui/ErrorText";
import { Select } from "../components/ui/Select";
import type { MonthlyReport, ReportCategoryChange } from "../lib/api";
import { categoryLabel, type CategoryNames } from "../lib/categories";
import { formatWon } from "../lib/format";
import { useCustomCategories, useGenerateInsight, useMonthlyReport } from "../lib/queries";

function monthTitle(month: string): string {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월 결산`;
}

function signedWon(diff: string): string {
  const n = Number(diff);
  return n > 0 ? `+${formatWon(n)}` : formatWon(n);
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-surface-raised border border-line rounded-lg p-4 space-y-3">
      <h3 className="text-sm text-label-alt">{title}</h3>
      {children}
    </section>
  );
}

function ChangeList({ items, tone, names }: {
  items: ReportCategoryChange[]; tone: string; names: CategoryNames;
}) {
  if (items.length === 0) return <p className="text-sm text-label-alt">없음</p>;
  return (
    <ul className="space-y-1 text-sm">
      {items.map((c) => (
        <li key={c.category} className={tone}>{`${categoryLabel(c.category, names)} ${signedWon(c.diff)}`}</li>
      ))}
    </ul>
  );
}

function SummaryCard({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-surface-raised border border-line rounded-lg p-4">
      <div className="text-xs text-label-alt">{label}</div>
      <div className="mt-1 text-xl font-semibold whitespace-nowrap">{value}</div>
      {note && <div className="mt-1 text-xs text-label-alt">{note}</div>}
    </div>
  );
}

function Summary({ s }: { s: NonNullable<MonthlyReport["summary"]> }) {
  const diff = s.spent_diff_pct;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <SummaryCard
        label="지출"
        value={formatWon(s.spent)}
        note={diff !== null ? `전월 대비 ${diff > 0 ? "+" : ""}${Math.round(diff)}%` : undefined}
      />
      <SummaryCard label="수입" value={formatWon(s.income)} />
      <SummaryCard
        label="순저축"
        value={formatWon(s.net_savings)}
        note={s.savings_rate !== null ? `저축률 ${Math.round(s.savings_rate)}%` : undefined}
      />
    </div>
  );
}

export function ReportPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("month") ?? undefined;
  const q = useMonthlyReport(requested);
  const generate = useGenerateInsight();
  const { names } = useCustomCategories();
  const r = q.data;

  if (q.isLoading) return <p className="p-8 text-label-alt text-sm">로딩…</p>;
  if (q.isError) {
    return (
      <Alert className="m-8">결산을 불러오는 중 오류가 발생했습니다.</Alert>
    );
  }
  if (!r || !r.month || !r.summary) {
    return <p className="p-8 text-label-alt">아직 거래가 없습니다. 거래내역에서 명세서를 업로드하세요.</p>;
  }

  const overItems = r.budget?.items.filter((i) => i.level === "over") ?? [];

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-2xl font-bold text-label-strong">{monthTitle(r.month)}</h2>
        <Select
          value={r.month}
          onChange={(e) => setParams({ month: e.target.value })}
          aria-label="결산 월 선택"
        >
          {r.available_months.map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
      </div>

      <Summary s={r.summary} />

      <Section title="예산 성적표">
        {r.budget ? (
          <>
            <p className="text-lg">{`${r.budget.total}개 중 ${r.budget.kept}개 지켰어요`}</p>
            {overItems.map((i) => <BudgetBar key={i.category} item={i} names={names} />)}
          </>
        ) : (
          <p className="text-sm text-label-alt">
            예산을 정하면 결산에 성적표가 나와요.{" "}
            <Link to="/budget" className="underline">예산 설정</Link>
          </p>
        )}
      </Section>

      {r.available_months.includes(r.summary.prev_month) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Section title="전월보다 늘어난 지출">
            <ChangeList items={r.category_changes.increased} tone="text-negative" names={names} />
          </Section>
          <Section title="전월보다 줄어든 지출">
            <ChangeList items={r.category_changes.decreased} tone="text-positive" names={names} />
          </Section>
        </div>
      ) : (
        // 전월 기록이 없으면 모든 카테고리가 "늘어남"으로 보이는 착시 → 비교 생략
        <Section title="전월 대비">
          <p className="text-sm text-label-alt">비교할 전월 기록이 없어요</p>
        </Section>
      )}

      <Section title="많이 쓴 카테고리 Top 5">
        <ul className="space-y-1 text-sm">
          {r.top_categories.map((c) => (
            <li key={c.category} className="flex justify-between gap-3">
              <span>{categoryLabel(c.category, names)}</span>
              <span className="text-label-neutral whitespace-nowrap">
                {`${formatWon(c.amount)} · ${Math.round(c.share * 100)}%`}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="이달의 인사이트">
        {r.insight ? (
          <div className="space-y-2 text-sm">
            <p>{r.insight.summary}</p>
            <ul className="space-y-1 text-label-neutral">
              {r.insight.highlights.map((h, i) => (
                <li key={i}><span className="font-medium">{h.title}</span> — {h.detail}</li>
              ))}
            </ul>
          </div>
        ) : (
          // 결산 조회(GET)는 인사이트를 만들지 않는다 — 생성은 사용자가 누를 때만.
          <div className="space-y-2">
            <p className="text-sm text-label-alt">아직 이 달의 인사이트가 없어요.</p>
            <Button
              size="xs"
              loading={generate.isPending}
              onClick={() => generate.mutate({ month: r.month!, force: false })}
            >
              {generate.isPending ? "생성 중…" : "인사이트 생성"}
            </Button>
            {generate.isError && <ErrorText>인사이트를 만들지 못했어요. 잠시 후 다시 시도하세요.</ErrorText>}
          </div>
        )}
      </Section>
    </div>
  );
}
