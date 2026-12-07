import type { TransactionRow } from "../lib/api";
import { CategoryChip } from "./CategoryChip";
import { CategoryDot } from "./CategoryDot";
import { PaymentChip } from "./PaymentChip";
import {
  categoryKind, categoryLabel, categoryNames, KIND_SHORT_LABELS, type CostType,
  type CustomCategory,
} from "../lib/categories";
import { groupByMonth, isIncome, type MonthGroup } from "../lib/monthGroups";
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
  /** 월별 카드로 나누고 헤더(그 달 수입·지출 합)를 보여준다. 기본 true.
   *  이미 하루치만 보여주는 곳(달력)은 false — 표 하나만 그린다. */
  monthHeaders?: boolean;
  /** 목록이 중간에 잘렸다(뒤에 더 있음) — 마지막 달은 일부만 왔을 수 있어 합계를 숨긴다. */
  truncated?: boolean;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-03" → "3 (목)" */
function dayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} (${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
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

function MonthHeader({ group, partial }: { group: MonthGroup; partial: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-3 py-3 rounded-t-lg bg-surface-raised border-b border-line">
      <h3 className="text-lg font-semibold text-label-strong">{monthTitle(group.month)}</h3>
      {partial ? (
        <span className="ml-auto text-xs text-label-alt">더 보기에 이어짐</span>
      ) : (
        <span className="ml-auto flex flex-wrap justify-end gap-x-4 text-sm tabular-nums whitespace-nowrap">
          {group.income > 0 && (
            <span className="text-primary-label">{`수입 +${won(group.income)}`}</span>
          )}
          <span className="text-label-strong">{`지출 ${won(group.expense)}`}</span>
          {group.income > 0 && (
            <span className="text-label-alt">{`합계 ${signedWon(group.income - group.expense)}`}</span>
          )}
        </span>
      )}
    </div>
  );
}

// 좁은 화면에서는 표의 한 줄을 격자로 접는다(1단: 날짜·가맹점·금액, 2단: 카테고리·삭제, 3단: 결제수단).
// sm 이상에서는 보통의 표. display를 바꾸면 표 의미가 사라지는 브라우저가 있어 role을 직접 준다.
const ROW_CLS =
  "grid grid-cols-[3.5rem_1fr_auto] gap-x-2 gap-y-1 px-3 py-3 border-t border-line first:border-t-0 "
  + "sm:table-row sm:p-0";
const CELL_CLS = "sm:table-cell sm:px-3 sm:py-2.5 sm:align-top sm:border-t sm:border-line";
const TH_CLS = "px-3 py-2 text-left font-normal";

export function TransactionList({
  items, onCategoryChange, onCategoryCreate, onDelete, payment,
  customCategories, hiddenCategories, monthHeaders = true, truncated = false,
}: Props) {
  const names = categoryNames(customCategories ?? []);
  function row(t: TransactionRow, prev: TransactionRow | undefined) {
    const income = isIncome(t);
    const amount = Number(t.amount);
    const newDay = !prev || prev.txn_date !== t.txn_date;
    // 대분류(수입 / 변동비 / 고정비 / 합계 제외)는 카테고리가 정한다 — 바꾸려면 카테고리를 바꾼다.
    const kind = categoryKind(t.effective_category ?? t.category, customCategories);
    return (
      <tr key={t.id} role="row" className={ROW_CLS}>
        <td role="cell" className={`${CELL_CLS} col-start-1 row-start-1 whitespace-nowrap tabular-nums`}>
          {/* 넓은 화면: 날짜 옆에 시각. 날짜 자리는 폭을 고정해 날짜가 생략된 줄도 시각이 같은 위치에 온다. */}
          <span className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
            <span className="sm:inline-block sm:w-12 sm:shrink-0">
              {newDay ? (
                <span className="text-label-strong">{dayLabel(t.txn_date)}</span>
              ) : (
                <span className="sr-only">{dayLabel(t.txn_date)}</span>
              )}
            </span>
            {t.txn_time && (
              <span className="text-xs text-label-alt">{t.txn_time.slice(0, 5)}</span>
            )}
          </span>
        </td>
        <td role="cell" className={`${CELL_CLS} col-start-2 row-start-1 min-w-0 break-words`}>
          {t.merchant_raw}
          {t.is_canceled && <span className="ml-2 text-negative text-xs">[취소]</span>}
          {t.source_type === "manual" && (
            <span className="ml-2 text-xs px-1.5 rounded bg-surface-hover text-label-neutral whitespace-nowrap">
              직접 입력
            </span>
          )}
        </td>
        <td role="cell" className={`${CELL_CLS} col-start-2 row-start-2 text-xs text-label-alt`}>
          {/* 윗줄 대분류, 아랫줄 카테고리. */}
          <span className="flex flex-col items-start gap-1">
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
                <CategoryDot category={t.effective_category ?? t.category} custom={customCategories} />
                <span>[{categoryLabel(t.effective_category ?? t.category, names)}]</span>
              </span>
            )}
          </span>
        </td>
        <td role="cell" className={`${CELL_CLS} col-start-2 row-start-3 text-xs text-label-alt empty:hidden sm:empty:table-cell`}>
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
        </td>
        <td
          role="cell"
          className={`${CELL_CLS} col-start-3 row-start-1 text-right tabular-nums whitespace-nowrap ${income ? "text-primary-label" : ""}`}
        >
          {income ? `+${won(-amount)}` : won(amount)}
        </td>
        {onDelete && (
          <td role="cell" className={`${CELL_CLS} col-start-3 row-start-2 text-right text-xs sm:leading-5`}>
            <button
              onClick={() => {
                if (window.confirm(`${t.txn_date} · ${t.merchant_raw} 거래를 삭제할까요?`)) onDelete(t.id);
              }}
              className="text-label-alt hover:text-negative whitespace-nowrap"
              aria-label={`삭제: ${t.merchant_raw}`}
            >
              삭제
            </button>
          </td>
        )}
      </tr>
    );
  }

  function table(rows: TransactionRow[], caption: string) {
    return (
      <table role="table" aria-label={caption} className="block sm:table sm:table-fixed w-full text-sm">
        <thead role="rowgroup" className="hidden sm:table-header-group text-xs text-label-alt">
          <tr role="row">
            <th role="columnheader" scope="col" className={`${TH_CLS} w-28`}>날짜</th>
            <th role="columnheader" scope="col" className={TH_CLS}>가맹점</th>
            <th role="columnheader" scope="col" className={`${TH_CLS} w-44`}>카테고리</th>
            <th role="columnheader" scope="col" className={`${TH_CLS} w-36`}>결제수단</th>
            <th role="columnheader" scope="col" className={`${TH_CLS} w-28 text-right`}>금액</th>
            {onDelete && (
              <th role="columnheader" scope="col" className={`${TH_CLS} w-12`}>
                <span className="sr-only">삭제</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block sm:table-row-group">
          {rows.map((t, i) => row(t, rows[i - 1]))}
        </tbody>
      </table>
    );
  }

  if (!monthHeaders) {
    return (
      <div data-testid="txn-list">
        {items.length > 0 && (
          <div className="border border-line rounded-lg">{table(items, "거래 목록")}</div>
        )}
      </div>
    );
  }

  const groups = groupByMonth(items);
  return (
    <div className="space-y-4" data-testid="txn-list">
      {groups.map((g, i) => (
        <section
          key={g.month}
          aria-label={monthTitle(g.month)}
          className="border border-line rounded-lg"
        >
          <MonthHeader group={g} partial={truncated && i === groups.length - 1} />
          {table(g.items, `${monthTitle(g.month)} 거래`)}
        </section>
      ))}
    </div>
  );
}
