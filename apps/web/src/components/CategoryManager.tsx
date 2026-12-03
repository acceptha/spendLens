import { useState } from "react";
import { CATEGORY_NAME_MAX_LENGTH, type CustomCategory } from "../lib/categories";
import {
  useCreateCategory, useCustomCategories, useDeleteCategory, useRenameCategory,
} from "../lib/queries";
import { Button } from "./ui/Button";
import { ErrorText } from "./ui/ErrorText";
import { TextField } from "./ui/TextField";

function errorMessage(err: unknown): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (detail === "DUPLICATE_CATEGORY_NAME") return "같은 이름의 카테고리가 이미 있습니다.";
  if (typeof detail === "object" && detail !== null
      && (detail as { error?: string }).error === "CATEGORY_LIMIT_REACHED") {
    return `카테고리는 ${(detail as { limit?: number }).limit ?? ""}개까지 추가할 수 있습니다.`;
  }
  return "저장하지 못했습니다. 잠시 후 다시 시도해주세요.";
}

/** 내 카테고리 추가·이름 변경·삭제. 기본 카테고리는 여기서 바꾸지 않는다. */
export function CategoryManager() {
  const [open, setOpen] = useState(false);
  const { list } = useCustomCategories();
  const create = useCreateCategory();
  const rename = useRenameCategory();
  const remove = useDeleteCategory();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  // 버튼은 부모(제목 줄)의 가로 배치에 그대로 놓이고, 패널은 그 아래 한 줄을 다 쓴다.
  const toggle = (
    <Button variant="text" type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      카테고리 관리
    </Button>
  );
  if (!open) return toggle;

  function resetErrors() {
    create.reset();
    rename.reset();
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

  const error = create.error ?? rename.error ?? remove.error;

  return (
    <>
    {toggle}
    <section
      aria-label="카테고리 관리"
      className="order-last w-full border border-line rounded p-3 space-y-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm text-label-strong">내 카테고리</h3>
        <Button variant="text" size="xs" onClick={() => setOpen(false)}>닫기</Button>
      </div>
      <p className="text-xs text-label-alt">
        추가한 카테고리는 거래의 카테고리 칩·필터·예산·대시보드에서 기본 카테고리처럼 쓸 수 있습니다.
        자동 분류는 기본 카테고리로만 되므로, 거래에서 직접 지정해 주세요.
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
                    rename.mutate({ key: c.key, name }, { onSuccess: () => setEditing(null) });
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
                  <Button size="xs" loading={rename.isPending}>저장</Button>
                  <Button variant="text" size="xs" type="button" onClick={() => setEditing(null)}>
                    취소
                  </Button>
                </form>
              ) : (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words text-label">{c.name}</span>
                  <span className="whitespace-nowrap">
                    <Button
                      variant="text" size="xs"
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
          create.mutate(name, { onSuccess: () => setNewName("") });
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
        <Button disabled={!newName.trim()} loading={create.isPending}>추가</Button>
      </form>
      {error && <ErrorText>{errorMessage(error)}</ErrorText>}
    </section>
    </>
  );
}
