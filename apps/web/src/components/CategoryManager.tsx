import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BUILTIN_CATEGORIES, CATEGORY_NAME_MAX_LENGTH, COST_TYPE_LABELS, categoryErrorMessage,
  categoryKind, categoryLabel, KIND_LABELS, type CategoryKind, type CostType,
} from "../lib/categories";
import {
  qk, useBuiltinCategories, useCreateCategory, useCustomCategories, useDeleteCategory,
  useRestoreCategory, useUpdateCategory,
} from "../lib/queries";
import { CategoryDot } from "./CategoryDot";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { ErrorText } from "./ui/ErrorText";
import { TextField } from "./ui/TextField";

/** 관리 화면의 한 줄 — 기본 카테고리와 추가 카테고리를 같은 모양으로 다룬다. */
type Row = {
  key: string;
  name: string;
  custom: boolean;
  deletable: boolean;
  count: number;
};

const OTHER: Record<CostType, CostType> = { fixed: "variable", variable: "fixed" };

/** 카테고리 관리 팝업. 지출은 변동비·고정비 두 칸, 그 아래 수입과 합계 제외.
 *  지출 두 칸에 기본 카테고리와 추가 카테고리를 함께 보여준다.
 *  - 어느 칸에서 추가하느냐가 곧 고정비/변동비다.
 *  - 추가 카테고리: 이름 변경, 반대 칸으로 옮기기, 삭제.
 *  - 기본 카테고리: 삭제(미분류·받은 돈·카드대금·내 계좌 이체 제외)와 되살리기.
 *  여는 버튼은 카테고리 필터 안에 있다(FilterBar의 "카테고리 추가·관리"). */
export function CategoryManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { list } = useCustomCategories();
  const builtin = useBuiltinCategories();
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const restore = useRestoreCategory();
  const [newName, setNewName] = useState<Record<CostType, string>>({ variable: "", fixed: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);

  // 거래 수는 다른 화면에서 카테고리를 고칠 때마다 달라지므로 열 때 다시 받는다.
  useEffect(() => {
    if (open) qc.invalidateQueries({ queryKey: qk.categories() });
  }, [open, qc]);

  function resetErrors() {
    create.reset();
    update.reset();
    remove.reset();
    restore.reset();
  }

  function close() {
    resetErrors();
    setEditing(null);
    setConfirming(null);
    onClose();
  }

  // 서버 응답 전에는 기본 카테고리를 모두 있는 것으로 보여준다(삭제 버튼만 없다).
  const info = Object.fromEntries(builtin.rows.map((r) => [r.key, r]));
  const builtinRows: Row[] = BUILTIN_CATEGORIES
    .filter((key) => !info[key]?.hidden)
    .map((key) => ({
      key,
      name: categoryLabel(key),
      custom: false,
      deletable: info[key]?.deletable ?? false,
      count: info[key]?.count ?? 0,
    }));
  const customRows: Row[] = list.map((c) => ({
    key: c.key, name: c.name, custom: true, deletable: true, count: c.count ?? 0,
  }));
  const rowsOf = (kind: CategoryKind) =>
    [...builtinRows, ...customRows].filter((r) => categoryKind(r.key, list) === kind);
  const hiddenKeys = BUILTIN_CATEGORIES.filter((key) => info[key]?.hidden);

  function submitNew(e: FormEvent, type: CostType) {
    e.preventDefault();
    const name = newName[type].trim();
    if (!name) return;
    resetErrors();
    create.mutate(
      { name, costType: type },
      { onSuccess: () => setNewName((prev) => ({ ...prev, [type]: "" })) },
    );
  }

  function renderRow(r: Row, type: CostType | null) {
    if (editing === r.key) {
      return (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const name = draft.trim();
            if (!name) return;
            update.mutate({ key: r.key, name }, { onSuccess: () => setEditing(null) });
          }}
        >
          <TextField
            aria-label={`${r.name} 새 이름`}
            value={draft}
            maxLength={CATEGORY_NAME_MAX_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            className="min-w-0 flex-1"
            autoFocus
          />
          <Button size="xs" loading={update.isPending}>저장</Button>
          <Button variant="text" size="xs" type="button" onClick={() => setEditing(null)}>
            취소
          </Button>
        </form>
      );
    }
    if (confirming === r.key) {
      return (
        <div className="rounded border border-line p-2 space-y-2">
          <p className="text-xs text-label">
            &lsquo;{r.name}&rsquo; 카테고리를 삭제할까요?{" "}
            {r.custom
              ? `이 카테고리로 지정한 거래 ${r.count}건은 자동 분류값으로 돌아가고, 예산도 함께 지워집니다.`
              : `이 카테고리의 거래 ${r.count}건은 미분류로 바뀌고, 예산도 함께 지워집니다. 나중에 되살려도 바뀐 거래는 돌아오지 않습니다.`}
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="text" size="xs" type="button" onClick={() => setConfirming(null)}>
              취소
            </Button>
            <Button
              size="xs" type="button" loading={remove.isPending}
              aria-label={`${r.name} 삭제 확인`}
              onClick={() => remove.mutate(r.key, { onSuccess: () => setConfirming(null) })}
            >
              삭제
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2">
        <CategoryDot category={r.key} custom={list} />
        <span className="min-w-0 break-words text-label">{r.name}</span>
        {r.count > 0 && <span className="text-xs text-label-alt whitespace-nowrap">{r.count}건</span>}
        <span className="ml-auto flex items-center gap-3 whitespace-nowrap">
          {r.custom && type && (
            <>
              <Button
                variant="text" size="xs" type="button"
                onClick={() => { resetErrors(); setEditing(r.key); setDraft(r.name); }}
                aria-label={`${r.name} 이름 변경`}
              >
                이름
              </Button>
              <Button
                variant="text" size="xs" type="button" disabled={update.isPending}
                onClick={() => { resetErrors(); update.mutate({ key: r.key, cost_type: OTHER[type] }); }}
                aria-label={`${r.name} ${COST_TYPE_LABELS[OTHER[type]]}로 옮기기`}
              >
                {COST_TYPE_LABELS[OTHER[type]]}로
              </Button>
            </>
          )}
          {r.deletable && (
            <Button
              variant="text" size="xs" type="button"
              onClick={() => { resetErrors(); setEditing(null); setConfirming(r.key); }}
              aria-label={`${r.name} 삭제`}
            >
              삭제
            </Button>
          )}
        </span>
      </div>
    );
  }

  const error = create.error ?? update.error ?? remove.error ?? restore.error;

  return (
    <Dialog open={open} title="카테고리 관리" onClose={close} className="max-w-2xl">
      <h3 className="mb-2 text-sm text-label-strong">지출</h3>
      <div className="grid gap-6 sm:grid-cols-2">
        {(["variable", "fixed"] as const).map((type) => (
          <section key={type} aria-label={COST_TYPE_LABELS[type]} className="space-y-2">
            <h4 className="text-xs text-label-alt">{COST_TYPE_LABELS[type]}</h4>
            <ul className="text-sm space-y-2">
              {rowsOf(type).map((r) => <li key={r.key}>{renderRow(r, type)}</li>)}
            </ul>
            <form className="flex items-center gap-2 pt-1" onSubmit={(e) => submitNew(e, type)}>
              <TextField
                aria-label={`새 ${COST_TYPE_LABELS[type]} 카테고리 이름`}
                placeholder={`${COST_TYPE_LABELS[type]} 카테고리 추가`}
                value={newName[type]}
                maxLength={CATEGORY_NAME_MAX_LENGTH}
                onChange={(e) => setNewName((prev) => ({ ...prev, [type]: e.target.value }))}
                className="min-w-0 flex-1"
              />
              <Button
                size="xs"
                disabled={!newName[type].trim()}
                loading={create.isPending}
                aria-label={`${COST_TYPE_LABELS[type]} 카테고리 추가`}
              >
                추가
              </Button>
            </form>
          </section>
        ))}
      </div>

      {(["income", "excluded"] as const).map((kind) => (
        <section
          key={kind}
          aria-label={KIND_LABELS[kind]}
          className="mt-5 border-t border-line pt-3 space-y-2"
        >
          <h3 className="text-sm text-label-strong">
            {KIND_LABELS[kind]}
            {kind === "excluded" && (
              <span className="ml-2 text-xs text-label-alt">
                두 번 집계되는 돈 — 지출·수입 합계에 넣지 않습니다
              </span>
            )}
          </h3>
          <ul className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {rowsOf(kind).map((r) => <li key={r.key}>{renderRow(r, null)}</li>)}
          </ul>
        </section>
      ))}

      {hiddenKeys.length > 0 && (
        <section aria-label="삭제한 기본 카테고리" className="mt-4 border-t border-line pt-3 space-y-2">
          <h3 className="text-xs text-label-alt">삭제한 기본 카테고리</h3>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {hiddenKeys.map((key) => (
              <li key={key} className="flex items-center gap-2">
                <CategoryDot category={key} />
                <span className="text-label-alt">{categoryLabel(key)}</span>
                <Button
                  variant="text" size="xs" type="button" disabled={restore.isPending}
                  onClick={() => { resetErrors(); restore.mutate(key); }}
                  aria-label={`${categoryLabel(key)} 되살리기`}
                >
                  되살리기
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-4 text-xs text-label-alt">
        추가한 카테고리는 거래에서 직접 지정합니다. 미분류·받은 돈·카드대금·내 계좌 이체는 삭제할 수 없습니다.
      </p>
      {error && <ErrorText>{categoryErrorMessage(error)}</ErrorText>}
    </Dialog>
  );
}
