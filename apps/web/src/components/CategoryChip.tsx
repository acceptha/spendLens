import { useState, useRef, useEffect } from "react";
import { CategoryDot } from "./CategoryDot";
import {
  BUILTIN_CATEGORIES, categoryLabel, categoryNames, type CustomCategory,
} from "../lib/categories";

/** 기본 카테고리 목록 (lib/categories의 BUILTIN_CATEGORIES). */
export const CATEGORIES = BUILTIN_CATEGORIES;
const NO_CUSTOM: CustomCategory[] = [];

type Props = {
  effective: string;
  isOverridden: boolean;
  onChange: (newCategory: string) => void;
  /** 사용자가 추가한 카테고리 — 기본 카테고리 뒤에 나온다. */
  custom?: CustomCategory[];
};

export function CategoryChip({ effective, isOverridden, onChange, custom = NO_CUSTOM }: Props) {
  const names = categoryNames(custom);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  // 서버 요청·낙관적 갱신·롤백은 부모의 useCategoryOverride가 담당한다 (여기서 보내면 이중 PATCH).
  function pick(cat: string) {
    setOpen(false);
    if (cat !== effective) onChange(cat);
  }

  // 사용자가 직접 고친 거래는 이름 뒤에 • 표시.
  const dot = isOverridden ? "•" : "";

  return (
    <div ref={ref} className="relative inline-block">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded border border-line-strong bg-surface-raised px-2 py-0.5 text-xs text-label-strong hover:border-line-emphasis"
        aria-label={`카테고리: ${categoryLabel(effective, names)}`}
      >
        <CategoryDot category={effective} custom={custom} />
        <span>{categoryLabel(effective, names)}{dot}</span>
        <span aria-hidden="true" className="text-label-alt">▾</span>
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 bg-surface-raised border border-line-strong rounded shadow-lg z-10 max-h-60 overflow-y-auto overflow-x-hidden">
          {[...CATEGORIES, ...custom.map((c) => c.key)].map((c) => (
            <button
              key={c}
              onClick={() => pick(c)}
              className={`flex w-full items-center gap-2 text-left pl-3 pr-6 py-1 text-xs hover:bg-surface-hover whitespace-nowrap ${
                c === effective ? "text-primary-label" : "text-label"
              }`}
            >
              <CategoryDot category={c} custom={custom} />
              <span>{c === effective ? "✓ " : ""}{categoryLabel(c, names)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
