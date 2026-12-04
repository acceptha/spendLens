import { useState } from "react";
import {
  CATEGORY_NAME_MAX_LENGTH, COST_TYPE_LABELS, categoryErrorMessage,
  type CostType, type CustomCategory,
} from "../lib/categories";
import {
  useCreateCategory, useCustomCategories, useDeleteCategory, useUpdateCategory,
} from "../lib/queries";
import { Button } from "./ui/Button";
import { ErrorText } from "./ui/ErrorText";
import { Select } from "./ui/Select";
import { TextField } from "./ui/TextField";

function CostTypeSelect({ value, onChange, label, disabled }: {
  value: CostType;
  onChange: (next: CostType) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as CostType)}
    >
      <option value="variable">{COST_TYPE_LABELS.variable}</option>
      <option value="fixed">{COST_TYPE_LABELS.fixed}</option>
    </Select>
  );
}

/** 내 카테고리 추가·이름 변경·고정비/변동비 지정·삭제. 기본 카테고리는 여기서 바꾸지 않는다.
 *  여는 버튼은 카테고리 필터 안에 있다(FilterBar의 "카테고리 관리"). */
export function CategoryManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { list } = useCustomCategories();
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const [newName, setNewName] = useState("");
  const [newCostType, setNewCostType] = useState<CostType>("variable");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  if (!open) return null;

  function resetErrors() {
    create.reset();
    update.reset();
    remove.reset();
  }

  function startEdit(c: CustomCategory) {
    resetErrors();
    setEditing(c.key);
    setDraft(c.name);
  }

  function confirmDelete(c: CustomCategory) {
    resetErrors();
    const ok = window.confirm(
      `'${c.name}' 카테고리를 삭제할까요?\n이 카테고리로 지정한 거래는 자동 분류값으로 돌아가고, 예산도 함께 지워집니다.`,
    );
    if (ok) remove.mutate(c.key);
  }

  const error = create.error ?? update.error ?? remove.error;

  return (
    <section
      aria-label="카테고리 관리"
      className="mb-4 border border-line rounded p-3 space-y-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm text-label-strong">내 카테고리</h3>
        <Button variant="text" size="xs" onClick={onClose}>닫기</Button>
      </div>
      <p className="text-xs text-label-alt">
        추가한 카테고리는 거래의 카테고리 칩·필터·예산·대시보드에서 기본 카테고리처럼 쓸 수 있습니다.
        자동 분류는 기본 카테고리로만 되므로, 거래에서 직접 지정해 주세요.
        매달 비슷하게 나가는 지출(예: 헬스장 회비)은 고정비로 두면 대시보드에서 고정비로 집계됩니다.
      </p>

      {list.length === 0 ? (
        <p className="text-sm text-label-alt">아직 추가한 카테고리가 없습니다.</p>
      ) : (
        <ul className="text-sm space-y-2">
          {list.map((c) => (
            <li key={c.key}>
              {editing === c.key ? (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = draft.trim();
                    if (!name) return;
                    update.mutate({ key: c.key, name }, { onSuccess: () => setEditing(null) });
                  }}
                >
                  <TextField
                    aria-label={`${c.name} 새 이름`}
                    value={draft}
                    maxLength={CATEGORY_NAME_MAX_LENGTH}
                    onChange={(e) => setDraft(e.target.value)}
                    className="flex-1 min-w-[120px]"
                    autoFocus
                  />
                  <Button size="xs" loading={update.isPending}>저장</Button>
                  <Button variant="text" size="xs" type="button" onClick={() => setEditing(null)}>
                    취소
                  </Button>
                </form>
              ) : (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words text-label">{c.name}</span>
                  <span className="flex items-center whitespace-nowrap">
                    <CostTypeSelect
                      label={`${c.name} 고정비·변동비`}
                      value={c.cost_type ?? "variable"}
                      disabled={update.isPending}
                      onChange={(next) => { resetErrors(); update.mutate({ key: c.key, cost_type: next }); }}
                    />
                    <Button
                      variant="text" size="xs" className="ml-1"
                      onClick={() => startEdit(c)}
                      aria-label={`${c.name} 이름 변경`}
                    >
                      이름 변경
                    </Button>
                    <Button
                      variant="text" size="xs" className="ml-1"
                      disabled={remove.isPending}
                      onClick={() => confirmDelete(c)}
                      aria-label={`${c.name} 삭제`}
                    >
                      삭제
                    </Button>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = newName.trim();
          if (!name) return;
          resetErrors();
          create.mutate(
            { name, costType: newCostType },
            { onSuccess: () => { setNewName(""); setNewCostType("variable"); } },
          );
        }}
      >
        <TextField
          aria-label="새 카테고리 이름"
          placeholder="예) 반려동물"
          value={newName}
          maxLength={CATEGORY_NAME_MAX_LENGTH}
          onChange={(e) => setNewName(e.target.value)}
          className="flex-1 min-w-[140px]"
        />
        <CostTypeSelect
          label="새 카테고리 고정비·변동비"
          value={newCostType}
          onChange={setNewCostType}
        />
        <Button disabled={!newName.trim()} loading={create.isPending}>추가</Button>
      </form>
      {error && <ErrorText>{categoryErrorMessage(error)}</ErrorText>}
    </section>
  );
}
