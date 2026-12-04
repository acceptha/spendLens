import { useState, useRef, useEffect, type FormEvent } from "react";
import { CategoryDot } from "./CategoryDot";
import { Button } from "./ui/Button";
import { ErrorText } from "./ui/ErrorText";
import { Select } from "./ui/Select";
import { TextField } from "./ui/TextField";
import {
  BUILTIN_CATEGORIES, CATEGORY_NAME_MAX_LENGTH, COST_TYPE_LABELS, categoryErrorMessage,
  categoryGroups, categoryLabel, categoryNames, type CostType, type CustomCategory,
} from "../lib/categories";

/** 기본 카테고리 목록 (lib/categories의 BUILTIN_CATEGORIES). */
export const CATEGORIES = BUILTIN_CATEGORIES;
const NO_CUSTOM: CustomCategory[] = [];

type Props = {
  effective: string;
  isOverridden: boolean;
  onChange: (newCategory: string) => void;
  /** 사용자가 추가한 카테고리 — 고정비/변동비 묶음 안에서 기본 카테고리 뒤에 나온다. */
  custom?: CustomCategory[];
  /** 사용자가 삭제한 기본 카테고리 — 목록에서 뺀다. */
  hidden?: string[];
  /** 주면 목록 아래에 "+ 새 카테고리"가 나온다. 카테고리를 만들고 이 거래에 지정하는 일은
   *  부모가 한다. 실패하면 reject — 입력란을 그대로 두고 이유를 보여준다. */
  onCreate?: (name: string, costType: CostType) => Promise<unknown>;
};

export function CategoryChip({
  effective, isOverridden, onChange, custom = NO_CUSTOM, hidden, onCreate,
}: Props) {
  const names = categoryNames(custom);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCostType, setNewCostType] = useState<CostType>("variable");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  function close() {
    setOpen(false);
    setCreating(false);
    setNewName("");
    setNewCostType("variable");
    setError(null);
  }

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    }
    if (open) document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  // 서버 요청·낙관적 갱신·롤백은 부모의 useCategoryOverride가 담당한다 (여기서 보내면 이중 PATCH).
  function pick(cat: string) {
    close();
    if (cat !== effective) onChange(cat);
  }

  async function submitNew(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || !onCreate || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onCreate(name, newCostType);
      close();
    } catch (err) {
      setError(categoryErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  // 사용자가 직접 고친 거래는 이름 뒤에 • 표시.
  const dot = isOverridden ? "•" : "";

  return (
    <div ref={ref} className="relative inline-block">
      <button
        onClick={() => (open ? close() : setOpen(true))}
        className="inline-flex items-center gap-1.5 rounded border border-line-strong bg-surface-raised px-2 py-0.5 text-xs text-label-strong hover:border-line-emphasis"
        aria-label={`카테고리: ${categoryLabel(effective, names)}`}
      >
        <CategoryDot category={effective} custom={custom} />
        <span>{categoryLabel(effective, names)}{dot}</span>
        <span aria-hidden="true" className="text-label-alt">▾</span>
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 bg-surface-raised border border-line-strong rounded shadow-lg z-10">
          <div className="max-h-60 overflow-y-auto overflow-x-hidden">
            {categoryGroups(custom, hidden).map((g) => (
              <div key={g.label} role="group" aria-label={g.label}>
                <div className="px-3 pt-2 pb-1 text-[11px] text-label-alt">{g.label}</div>
                {g.keys.map((c) => (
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
            ))}
          </div>
          {onCreate && (
            // 목록이 길어도 항상 보이도록 스크롤 영역 밖에 둔다.
            creating ? (
              <form onSubmit={submitNew} className="border-t border-line p-2 space-y-2 w-56">
                <TextField
                  aria-label="새 카테고리 이름"
                  placeholder="예) 반려동물"
                  value={newName}
                  maxLength={CATEGORY_NAME_MAX_LENGTH}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") close(); }}
                  className="w-full"
                  autoFocus
                />
                <div className="flex items-center gap-2">
                  <Select
                    aria-label="새 카테고리 고정비·변동비"
                    value={newCostType}
                    onChange={(e) => setNewCostType(e.target.value as CostType)}
                  >
                    <option value="variable">{COST_TYPE_LABELS.variable}</option>
                    <option value="fixed">{COST_TYPE_LABELS.fixed}</option>
                  </Select>
                  <Button size="xs" disabled={!newName.trim()} loading={saving} className="ml-auto">
                    추가
                  </Button>
                  <Button variant="text" size="xs" type="button" onClick={() => setCreating(false)}>
                    취소
                  </Button>
                </div>
                <p className="text-[11px] text-label-alt whitespace-normal">
                  추가하면 이 거래에 바로 지정됩니다.
                </p>
                {error && <ErrorText>{error}</ErrorText>}
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="block w-full border-t border-line px-3 py-2 text-left text-xs text-label-alt hover:bg-surface-hover hover:text-label-strong whitespace-nowrap"
              >
                + 새 카테고리
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
