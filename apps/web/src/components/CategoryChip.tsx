import { useState, useRef, useEffect } from "react";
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

  const bg = effective === "unknown" ? "bg-zinc-700" : "bg-blue-700";
  const dot = isOverridden ? "•" : "";

  return (
    <div ref={ref} className="relative inline-block">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`${bg} text-label-strong text-xs px-2 py-0.5 rounded`}
        aria-label={`카테고리: ${categoryLabel(effective, names)}`}
      >
        {categoryLabel(effective, names)}{dot} ▾
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 bg-surface-raised border border-line-strong rounded shadow-lg z-10 max-h-60 overflow-y-auto">
          {[...CATEGORIES, ...custom.map((c) => c.key)].map((c) => (
            <button
              key={c}
              onClick={() => pick(c)}
              className={`block w-full text-left px-3 py-1 text-xs hover:bg-surface-hover whitespace-nowrap ${
                c === effective ? "text-primary-label" : "text-label"
              }`}
            >
              {c === effective ? "✓ " : "  "}{categoryLabel(c, names)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
