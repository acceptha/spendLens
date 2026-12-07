import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, DonutChart, Title } from "@tremor/react";
import { InsightCard } from "../components/InsightCard";
import { Alert } from "../components/ui/Alert";
import { Select } from "../components/ui/Select";
import { BudgetSummaryCard } from "../components/BudgetSummaryCard";
import { MetricStrip } from "../components/MetricStrip";
import { CashflowChart } from "../components/CashflowChart";
import { CategoryTrendCard } from "../components/CategoryTrendCard";
import { CostTypeCard } from "../components/CostTypeCard";
import { PaymentMethodCard } from "../components/PaymentMethodCard";
import { categoryKey, categoryLabel } from "../lib/categories";
import { categoryColor } from "../lib/categoryColors";
import { formatWon } from "../lib/format";
import {
  useMonths, useSummary, useByCategory, useCashflow, useTopMerchants, useByCostType,
  useCustomCategories,
} from "../lib/queries";

export function DashboardPage() {
  const nav = useNavigate();
  const monthsQuery = useMonths();
  const months = monthsQuery.data ?? [];
  // 사용자가 고르기 전엔 null → 항상 최신 months[0]을 따른다(파생값). useEffect 동기화 금지.
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const month = selectedMonth ?? months[0];

  const summaryQ = useSummary(month);
  const byCategoryQ = useByCategory(month);
  const cashflowQ = useCashflow(6);
  const topMerchantsQ = useTopMerchants(month, 5);
  const byCostTypeQ = useByCostType(month);
  const { names, list: customCategories } = useCustomCategories();

  if (!monthsQuery.isLoading && months.length === 0) {
    return (
      <div className="p-8 text-label-alt">
        아직 거래가 없습니다. /app에서 명세서를 업로드하세요.
      </div>
    );
  }

  // 비활성 쿼리(enabled:false)는 v5에서 isPending이 계속 true → isLoading으로 판정해야 무한 스피너 방지.
  const isLoading =
    monthsQuery.isLoading || summaryQ.isLoading || byCategoryQ.isLoading ||
    cashflowQ.isLoading || topMerchantsQ.isLoading || byCostTypeQ.isLoading;
  const isError =
    monthsQuery.isError || summaryQ.isError || byCategoryQ.isError ||
    cashflowQ.isError || topMerchantsQ.isError || byCostTypeQ.isError;

  const summary = summaryQ.data ?? null;
  const byCategory = byCategoryQ.data ?? [];
  const cashflow = cashflowQ.data ?? [];
  const topMerchants = topMerchantsQ.data ?? [];
  const byCostType = byCostTypeQ.data ?? [];

  return (
    <div className="p-4 sm:p-6 space-y-4">
      {isError && (
        <Alert>대시보드 데이터를 불러오는 중 오류가 발생했습니다.</Alert>
      )}
      <div className="flex items-center gap-3">
        <Select value={month ?? ""} onChange={(e) => setSelectedMonth(e.target.value)} aria-label="월 선택">
          {months.map((m) => (<option key={m} value={m}>{m}</option>))}
        </Select>
        {month && (
          <Link to={`/report?month=${month}`} className="text-sm text-label-alt hover:text-label-strong">
            이 달 결산 보기 →
          </Link>
        )}
      </div>

      {isLoading ? (
        <p className="text-label-alt text-sm">로딩…</p>
      ) : (
        <div className="space-y-4">
          {month && <InsightCard month={month} />}
          <BudgetSummaryCard month={month} />
          {summary && <MetricStrip summary={summary} />}
          <CashflowChart data={cashflow} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <Title>카테고리별 지출</Title>
              <p className="text-xs text-label-alt mt-1">카테고리를 클릭하면 해당 거래로 이동합니다.</p>
              <DonutChart
                data={byCategory.map((c) => ({ name: categoryLabel(c.category, names), value: Number(c.amount) }))}
                category="value" index="name"
                valueFormatter={formatWon}
                colors={byCategory.map((c) => categoryColor(c.category, customCategories))}
                onValueChange={(v) => {
                  if (v?.name) nav(`/app?category=${encodeURIComponent(categoryKey(String(v.name), names))}`);
                }}
              />
            </Card>
            <CostTypeCard data={byCostType} names={names} custom={customCategories} />
          </div>
          <CategoryTrendCard />
          <PaymentMethodCard month={month} />
          <Card>
            <Title>Top 5 가맹점</Title>
            <ul className="text-sm text-label-neutral space-y-1 mt-2">
              {topMerchants.length === 0 ? (
                <li className="text-label-alt">데이터 없음</li>
              ) : (
                topMerchants.map((t, i) => (
                  <li key={t.merchant_raw} className="flex justify-between">
                    <span>{i + 1}. {t.merchant_raw}</span>
                    <span>₩{Number(t.amount).toLocaleString()} ({t.count}건)</span>
                  </li>
                ))
              )}
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
