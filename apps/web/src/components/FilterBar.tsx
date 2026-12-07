import { useEffect, useRef, useState, type ReactNode } from "react";
import { fetchMonths } from "../lib/api";
import { CategoryDot } from "./CategoryDot";
import {
  categoryGroups, categoryLabel, categoryNames, type CustomCategory,
} from "../lib/categories";
import { Button } from "./ui/Button";
import { Select } from "./ui/Select";
import { TextField } from "./ui/TextField";
import { FIELD } from "./ui/fieldStyles";

type Props = {
  month: string | null;
  setMonth: (m: string | null) => void;
  categories: string[];
  setCategories: (cs: string[]) => void;
  search: string;
  setSearch: (s: string) => void;
  /** 결제수단 필터 — options를 주면 드롭다운이 나온다. */
  paymentMethod?: string | null;
  setPaymentMethod?: (m: string | null) => void;
  paymentOptions?: { value: string; label: string }[];
  /** 사용자가 추가한 카테고리 — 고정비/변동비 묶음 안에서 기본 카테고리 뒤에 나온다. */
  customCategories?: CustomCategory[];
  /** 사용자가 삭제한 기본 카테고리 — 목록에서 뺀다. */
  hiddenCategories?: string[];
  /** 필터들 앞(맨 왼쪽)에 놓는 것 — 거래내역의 "+ 직접 입력" 버튼. 필터와는 구분선으로 나뉜다. */
  leading?: ReactNode;
  /** 주면 카테고리 목록 아래에 "카테고리 관리"가 나온다. */
  onManageCategories?: () => void;
};

export function FilterBar({
  month, setMonth, categories, setCategories, search, setSearch,
  paymentMethod = null, setPaymentMethod, paymentOptions, customCategories = [],
  hiddenCategories, onManageCategories, leading,
}: Props) {
  const names = categoryNames(customCategories);
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    fetchMonths().then(setAvailableMonths).catch(() => setAvailableMonths([]));
  }, []);

  // <details>는 outside click으로 자동으로 안 닫힘 → mousedown 리스너로 처리
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      const el = detailsRef.current;
      if (el && el.open && !el.contains(e.target as Node)) {
        el.open = false;
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function toggleCategory(c: string) {
    if (categories.includes(c)) {
      setCategories(categories.filter((x) => x !== c));
    } else {
      setCategories([...categories, c]);
    }
  }

  const hasFilter =
    month !== null || paymentMethod !== null || categories.length > 0 || search !== "";

  function clearAll() {
    setMonth(null);
    setPaymentMethod?.(null);
    setCategories([]);
    setSearch("");
  }

  return (
    <div className="border-b border-line">
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* 고르는 필터는 왼쪽, 검색은 오른쪽. 좁은 화면에서는 검색이 맨 위 한 줄을 쓴다. */}
          <div className="relative order-first w-full sm:order-last sm:ml-auto sm:w-60">
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-label-alt"
            >
              <circle cx="8.5" cy="8.5" r="5.5" />
              <path d="M13 13l4 4" />
            </svg>
            <TextField
              type="text"
              placeholder="가맹점 검색"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-8"
              aria-label="검색"
            />
            {search !== "" && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="검색어 지우기"
                className="absolute right-1 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-sm text-label-alt hover:text-label-strong"
              >
                ✕
              </button>
            )}
          </div>

          {leading && (
            <>
              {leading}
              <span aria-hidden="true" className="h-5 w-px bg-line-strong" />
            </>
          )}

          <Select
            value={month ?? ""}
            onChange={(e) => setMonth(e.target.value || null)}
            aria-label="월 선택"
          >
            <option value="">전체 기간</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>

          {paymentOptions && setPaymentMethod && (
            <Select
              value={paymentMethod ?? ""}
              onChange={(e) => setPaymentMethod(e.target.value || null)}
              aria-label="결제수단 선택"
            >
              <option value="">전체 결제수단</option>
              {paymentOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          )}

          <details ref={detailsRef} className="relative">
            <summary
              aria-label={categories.length > 0 ? `카테고리 ${categories.length}개 선택됨` : "카테고리 선택"}
              className={`${FIELD.sm} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
            >
              카테고리
              {categories.length > 0 && (
                <span className="ml-1 text-primary-label">{categories.length}</span>
              )}
              <span aria-hidden="true" className="ml-1.5 text-xs text-label-alt">▾</span>
            </summary>
            <div className="absolute top-full left-0 mt-1 bg-surface-raised border border-line rounded shadow-xl z-10 whitespace-nowrap">
              <div className="p-2 max-h-64 overflow-y-auto">
              {categoryGroups(customCategories, hiddenCategories).map((g) => (
                <div key={g.label} role="group" aria-label={g.label}>
                  <div className="px-2 pt-1.5 pb-1 text-[11px] text-label-alt">{g.label}</div>
                  {g.keys.map((c) => (
                    <label key={c} className="flex items-center gap-2 text-xs text-label hover:bg-surface-hover px-2 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={categories.includes(c)}
                        onChange={() => toggleCategory(c)}
                        aria-label={categoryLabel(c, names)}
                      />
                      <CategoryDot category={c} custom={customCategories} />
                      {categoryLabel(c, names)}
                    </label>
                  ))}
                </div>
              ))}
              </div>
              {onManageCategories && (
                // 목록이 길어도 항상 보이도록 스크롤 영역 밖에 둔다.
                <button
                  type="button"
                  onClick={() => {
                    if (detailsRef.current) detailsRef.current.open = false;
                    onManageCategories();
                  }}
                  className="block w-full border-t border-line px-4 py-2 text-left text-xs text-label-alt hover:bg-surface-hover hover:text-label-strong"
                >
                  + 카테고리 추가·관리
                </button>
              )}
            </div>
          </details>
        </div>

        {hasFilter && (
          <div className="flex flex-wrap items-center gap-2">
            {/* 선택한 카테고리 — 하나씩 뺄 수 있다. */}
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => toggleCategory(c)}
                aria-label={`${categoryLabel(c, names)} 필터 빼기`}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-raised px-2.5 py-1 text-xs text-label hover:border-line-emphasis hover:text-label-strong"
              >
                <CategoryDot category={c} custom={customCategories} />
                {categoryLabel(c, names)}
                <span aria-hidden="true" className="ml-1.5 text-label-alt">✕</span>
              </button>
            ))}
            <Button variant="text" size="xs" onClick={clearAll}>전체 초기화</Button>
          </div>
        )}
      </div>
    </div>
  );
}
