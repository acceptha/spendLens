import type { TransactionRow } from "../lib/api";
import { CategoryChip } from "./CategoryChip";
import { EssentialToggle } from "./EssentialToggle";
import { PaymentChip } from "./PaymentChip";
import { categoryLabel } from "../lib/categories";
import { groupByDay, isIncome, type DayGroup } from "../lib/dayGroups";
import type { PaymentNames } from "../lib/paymentMethods";

// W3: TransactionRow는 lib/api.ts의 단일 타입 — 여기선 re-export로 backward-compat
export type Txn = TransactionRow;

type Props = {
  items: TransactionRow[];
  onCategoryChange?: (id: string, newCategory: string) => void;
  onEssentialChange?: (id: string, override: boolean | null) => void;
  onDelete?: (id: string) => void;
  /** 결제수단 칩 — 주면 거래마다 결제수단을 보여주고 바꿀 수 있다. */
  payment?: {
    options: string[];
    names: PaymentNames;
    onChange: (id: string, method: string | null) => void;
  };
  /** 날짜별로 묶고 날짜 헤더(그날 수입·지출 합)를 보여준다. 기본 true.
   *  이미 하루치만 보여주는 곳(달력)은 false. */
  dayHeaders?: boolean;
  /** 목록이 중간에 잘렸다(뒤에 더 있음) — 마지막 날짜는 일부만 왔을 수 있어 합계를 숨긴다. */
  truncated?: boolean;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function weekday(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function won(n: number): string {
  return `${n.toLocaleString()}원`;
}

function DayHeader({ group, partial }: { group: DayGroup; partial: boolean }) {
  const [y, m, d] = group.date.split("-");
  return (
    <div className="flex items-center gap-3 px-3 py-2 rounded-t-lg bg-surface-raised border-b border-line">
      <span className="text-2xl font-semibold tabular-nums text-label-strong">{Number(d)}</span>
      <span className="flex flex-col items-start gap-0.5">
        <span className="text-xs text-label-alt tabular-nums">{`${y}.${m}`}</span>
        <span className="text-xs px-1.5 rounded bg-surface-hover text-label-neutral">
          {`${weekday(group.date)}요일`}
        </span>
      </span>
      {partial ? (
        <span className="ml-auto text-xs text-label-alt">더 보기에 이어짐</span>
      ) : (
        <span className="ml-auto flex flex-wrap justify-end gap-x-4 text-sm tabular-nums whitespace-nowrap">
          {group.income > 0 && (
            <span className="text-primary-label">
              <span className="sr-only">수입 </span>{`+${won(group.income)}`}
            </span>
          )}
          <span className="text-label-strong">
            <span className="sr-only">지출 </span>{won(group.expense)}
          </span>
        </span>
      )}
    </div>
  );
}

export function TransactionList({
  items, onCategoryChange, onEssentialChange, onDelete, payment,
  dayHeaders = true, truncated = false,
}: Props) {
  const groups = groupByDay(items);

  function row(t: TransactionRow) {
    const income = isIncome(t);
    const amount = Number(t.amount);
    return (
      <li key={t.id} className="px-3 py-3">
        <div className="flex justify-between items-start gap-3">
          <span className="min-w-0 break-words">
            {t.merchant_raw}
            {t.is_canceled && <span className="ml-2 text-negative text-xs">[취소]</span>}
            {t.source_type === "manual" && (
              <span className="ml-2 text-xs px-1.5 rounded bg-surface-hover text-label-neutral">직접 입력</span>
            )}
          </span>
          <span
            className={`tabular-nums whitespace-nowrap shrink-0 ${income ? "text-primary-label" : ""}`}
          >
            {income ? `+${won(-amount)}` : won(amount)}
          </span>
        </div>
        <div className="text-xs text-label-alt mt-1 flex flex-wrap items-center gap-2">
          {onCategoryChange ? (
            <CategoryChip
              effective={t.effective_category}
              isOverridden={t.user_category_override !== null}
              onChange={(newCat) => onCategoryChange(t.id, newCat)}
            />
          ) : (
            <span>[{categoryLabel(t.effective_category ?? t.category)}]</span>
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
            t.card_last4 && <span>· ****-{t.card_last4}</span>
          )}
          {t.txn_time && <span className="tabular-nums">{t.txn_time.slice(0, 5)}</span>}
          {onEssentialChange && (
            <EssentialToggle
              override={t.essential_override ?? null}
              effective={t.effective_essential ?? false}
              onChange={(ov) => onEssentialChange(t.id, ov)}
            />
          )}
          {onDelete && (
            <button
              onClick={() => {
                if (window.confirm(`${t.txn_date} · ${t.merchant_raw} 거래를 삭제할까요?`)) onDelete(t.id);
              }}
              className="ml-auto text-label-alt hover:text-negative"
              aria-label={`삭제: ${t.merchant_raw}`}
            >
              삭제
            </button>
          )}
        </div>
      </li>
    );
  }

  if (!dayHeaders) {
    return (
      <div data-testid="txn-list">
        {items.length > 0 && (
          <ul className="border border-line rounded-lg divide-y divide-line">{items.map(row)}</ul>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="txn-list">
      {groups.map((g, i) => (
        <section
          key={g.date}
          aria-label={`${g.date} ${weekday(g.date)}요일`}
          className="border border-line rounded-lg"
        >
          <DayHeader group={g} partial={truncated && i === groups.length - 1} />
          <ul className="divide-y divide-line">{g.items.map(row)}</ul>
        </section>
      ))}
    </div>
  );
}
