import type { TransactionRow } from "../lib/api";
import { CategoryChip } from "./CategoryChip";
import { CategoryDot } from "./CategoryDot";
import { CategoryIcon } from "./CategoryIcon";
import { PaymentChip } from "./PaymentChip";
import {
  categoryKind, categoryLabel, categoryNames, KIND_SHORT_LABELS, type CostType,
  type CustomCategory,
} from "../lib/categories";
import { groupByDay, groupByMonth, isIncome, type DayGroup, type MonthGroup } from "../lib/monthGroups";
import type { PaymentNames } from "../lib/paymentMethods";

// W3: TransactionRow는 lib/api.ts의 단일 타입 — 여기선 re-export로 backward-compat
export type Txn = TransactionRow;

type Props = {
  items: TransactionRow[];
  onCategoryChange?: (id: string, newCategory: string) => void;
  /** 주면 카테고리 칩에서 새 카테고리를 만들어 그 거래에 바로 지정할 수 있다. 실패하면 reject. */
  onCategoryCreate?: (id: string, name: string, costType: CostType) => Promise<unknown>;
  onDelete?: (id: string) => void;
  /** 결제수단 칩 — 주면 거래마다 결제수단을 보여주고 바꿀 수 있다. */
  payment?: {
    options: string[];
    names: PaymentNames;
    onChange: (id: string, method: string | null) => void;
  };
  /** 사용자가 추가한 카테고리 — 칩에서 고를 수 있고, 이름으로 표시된다. */
  customCategories?: CustomCategory[];
  /** 사용자가 삭제한 기본 카테고리 — 칩의 고르는 목록에서 뺀다. */
  hiddenCategories?: string[];
  /** 월별로 나누고 그 달 요약(수입·지출 합)과 날짜별 카드를 보여준다. 기본 true.
   *  이미 하루치만 보여주는 곳(달력)은 false — 카드 하나에 목록만 그린다. */
  monthHeaders?: boolean;
  /** 목록이 중간에 잘렸다(뒤에 더 있음) — 마지막 달은 일부만 왔을 수 있어 합계를 숨긴다. */
  truncated?: boolean;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-03" → "3일 목요일" */
function dayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d}일 ${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}요일`;
}

function monthTitle(month: string): string {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;
}

function won(n: number): string {
  return `${n.toLocaleString()}원`;
}

/** 1500 → "+1,500원", -1500 → "−1,500원" */
function signedWon(n: number): string {
  return `${n < 0 ? "−" : "+"}${won(Math.abs(n))}`;
}

const CARD_CLS = "rounded-lg border border-line bg-surface-raised";

/** 그 달 요약 — 지출을 크게, 수입·합계는 아래 작은 칸에. */
function MonthSummary({ group, partial }: { group: MonthGroup; partial: boolean }) {
  return (
    <div className={`${CARD_CLS} p-5 space-y-3`}>
      <h3 className="text-sm text-label-alt">{monthTitle(group.month)}</h3>
      {partial ? (
        <p className="text-xs text-label-alt">더 보기에 이어짐</p>
      ) : (
        <>
          <p className="text-2xl sm:text-3xl font-bold tracking-tight text-label-strong tabular-nums">
            {`지출 ${won(group.expense)}`}
          </p>
          {group.income > 0 && (
            <div className="flex gap-2 text-sm tabular-nums">
              <span className="flex-1 rounded bg-primary-surface px-3 py-2 font-medium text-primary-label">
                {`수입 +${won(group.income)}`}
              </span>
              <span className="flex-1 rounded bg-surface px-3 py-2 font-medium text-label">
                {`합계 ${signedWon(group.income - group.expense)}`}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function TransactionList({
  items, onCategoryChange, onCategoryCreate, onDelete, payment,
  customCategories, hiddenCategories, monthHeaders = true, truncated = false,
}: Props) {
  const names = categoryNames(customCategories ?? []);

  function row(t: TransactionRow) {
    const income = isIncome(t);
    const amount = Number(t.amount);
    const category = t.effective_category ?? t.category;
    // 대분류(수입 / 변동비 / 고정비 / 합계 제외)는 카테고리가 정한다 — 바꾸려면 카테고리를 바꾼다.
    const kind = categoryKind(category, customCategories);
    return (
      <li key={t.id} className="flex items-start gap-3 border-t border-line py-3 first:border-t-0">
        <CategoryIcon category={category} custom={customCategories} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 break-words font-medium text-label-strong">
              {t.merchant_raw}
              {t.is_canceled && <span className="ml-2 text-negative text-xs font-normal">[취소]</span>}
              {t.source_type === "manual" && (
                <span className="ml-2 text-xs font-normal px-1.5 py-0.5 rounded bg-surface-hover text-label-neutral whitespace-nowrap">
                  직접 입력
                </span>
              )}
            </span>
            {/* 색만으로 구분하지 않도록 들어온 돈은 +, 나간 돈은 −를 붙인다. 취소(환불)는 돌려받은 돈이라 +. */}
            <span
              className={`ml-auto shrink-0 font-bold tabular-nums whitespace-nowrap ${
                income ? "text-primary-label" : "text-label-strong"
              }`}
            >
              {signedWon(-amount)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-label-alt">
            <span className="whitespace-nowrap">{KIND_SHORT_LABELS[kind]}</span>
            {onCategoryChange ? (
              <CategoryChip
                effective={t.effective_category}
                isOverridden={t.user_category_override !== null}
                custom={customCategories}
                hidden={hiddenCategories}
                onChange={(newCat) => onCategoryChange(t.id, newCat)}
                onCreate={onCategoryCreate
                  && ((name, type) => onCategoryCreate(t.id, name, type))}
              />
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <CategoryDot category={category} custom={customCategories} />
                <span>[{categoryLabel(category, names)}]</span>
              </span>
            )}
            {payment && t.payment_method ? (
              <PaymentChip
                method={t.payment_method}
                isOverridden={t.payment_method_override != null}
                options={payment.options}
                names={payment.names}
                onChange={(m) => payment.onChange(t.id, m)}
              />
            ) : (
              t.card_last4 && <span>****-{t.card_last4}</span>
            )}
            {t.txn_time && <span className="tabular-nums">{t.txn_time.slice(0, 5)}</span>}
            {onDelete && (
              <button
                onClick={() => {
                  if (window.confirm(`${t.txn_date} · ${t.merchant_raw} 거래를 삭제할까요?`)) onDelete(t.id);
                }}
                className="ml-auto text-label-alt hover:text-negative whitespace-nowrap"
                aria-label={`삭제: ${t.merchant_raw}`}
              >
                삭제
              </button>
            )}
          </div>
        </div>
      </li>
    );
  }

  /** 하루치 카드 — 위에 날짜와 그날 수입·지출, 아래에 거래 목록. */
  function dayCard(day: DayGroup) {
    return (
      <div key={day.date} className={`${CARD_CLS} px-4 pt-3 pb-1`}>
        <div className="flex items-baseline justify-between gap-3 text-sm text-label-alt">
          <h4 className="font-medium">{dayLabel(day.date)}</h4>
          <span className="flex gap-3 tabular-nums whitespace-nowrap">
            {day.income > 0 && <span className="text-primary-label">{signedWon(day.income)}</span>}
            {day.expense !== 0 && <span>{signedWon(-day.expense)}</span>}
          </span>
        </div>
        <ul aria-label={`${dayLabel(day.date)} 거래`} className="text-sm">
          {day.items.map(row)}
        </ul>
      </div>
    );
  }

  if (!monthHeaders) {
    return (
      <div data-testid="txn-list">
        {items.length > 0 && (
          <ul aria-label="거래 목록" className={`${CARD_CLS} px-4 py-1 text-sm`}>
            {items.map(row)}
          </ul>
        )}
      </div>
    );
  }

  const groups = groupByMonth(items);
  return (
    <div className="space-y-6" data-testid="txn-list">
      {groups.map((g, i) => (
        <section key={g.month} aria-label={monthTitle(g.month)} className="space-y-3">
          <MonthSummary group={g} partial={truncated && i === groups.length - 1} />
          {groupByDay(g.items).map(dayCard)}
        </section>
      ))}
    </div>
  );
}
