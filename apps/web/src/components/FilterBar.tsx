import { useEffect, useRef, useState } from "react";
import { fetchMonths } from "../lib/api";
import { CATEGORIES } from "./CategoryChip";
import { categoryLabel, categoryNames, type CustomCategory } from "../lib/categories";
import { Button } from "./ui/Button";
import { Select } from "./ui/Select";
import { TextField } from "./ui/TextField";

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
  /** 사용자가 추가한 카테고리 — 기본 카테고리 뒤에 나온다. */
  customCategories?: CustomCategory[];
};

export function FilterBar({
  month, setMonth, categories, setCategories, search, setSearch,
  paymentMethod = null, setPaymentMethod, paymentOptions, customCategories = [],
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

  return (
    <div className="border-b border-line">
      <div className="max-w-4xl mx-auto flex flex-wrap gap-2 px-4 sm:px-8 py-4 items-center">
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
          <summary className="cursor-pointer text-sm text-label-alt px-2 py-1 border border-line-strong rounded list-none">
            카테고리 ({categories.length})
          </summary>
          <div className="absolute top-full left-0 mt-1 bg-surface-raised border border-line-strong rounded p-2 z-10 max-h-72 overflow-y-auto whitespace-nowrap">
            {[...CATEGORIES, ...customCategories.map((c) => c.key)].map((c) => (
              <label key={c} className="block text-xs text-label hover:bg-surface-hover px-2 py-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={categories.includes(c)}
                  onChange={() => toggleCategory(c)}
                  className="mr-2"
                  aria-label={categoryLabel(c, names)}
                />
                {categoryLabel(c, names)}
              </label>
            ))}
          </div>
        </details>
  
        {categories.length > 0 && (
          <Button variant="text" size="xs" onClick={() => setCategories([])}>
            ✕ 카테고리 초기화
          </Button>
        )}
  
        <TextField
          type="text"
          placeholder="가맹점 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[120px]"
          aria-label="검색"
        />
      </div>
    </div>
  );
}
