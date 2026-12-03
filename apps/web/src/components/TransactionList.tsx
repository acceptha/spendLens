import type { TransactionRow } from "../lib/api";
import { CategoryChip } from "./CategoryChip";
import { EssentialToggle } from "./EssentialToggle";
import { PaymentChip } from "./PaymentChip";
import { categoryLabel } from "../lib/categories";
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
};

export function TransactionList({
  items, onCategoryChange, onEssentialChange, onDelete, payment,
}: Props) {
  return (
    <ul className="space-y-2" data-testid="txn-list">
      {items.map((t) => (
        <li key={t.id} className="border border-line rounded p-3">
          <div className="flex justify-between items-start gap-3">
            <span className="min-w-0 break-words">
              {t.txn_date} · {t.merchant_raw}
              {t.is_canceled && <span className="ml-2 text-negative text-xs">[취소]</span>}
              {t.source_type === "manual" && (
                <span className="ml-2 text-xs px-1.5 rounded bg-surface-hover text-label-neutral">직접 입력</span>
              )}
            </span>
            <span className="font-mono whitespace-nowrap shrink-0">{Number(t.amount).toLocaleString()}원</span>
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
      ))}
    </ul>
  );
}
