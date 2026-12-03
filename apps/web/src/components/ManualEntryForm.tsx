import { useState } from "react";
import { CATEGORIES } from "./CategoryChip";
import { categoryLabel } from "../lib/categories";
import { todayKST } from "../lib/month";
import { paymentLabel, paymentOptions } from "../lib/paymentMethods";
import { useCreateTransaction, useCustomCategories, usePaymentMethods } from "../lib/queries";
import { Button } from "./ui/Button";
import { ErrorText } from "./ui/ErrorText";
import { Select } from "./ui/Select";
import { TextField } from "./ui/TextField";

const ERRORS: Record<string, string> = {
  FUTURE_DATE: "미래 날짜는 입력할 수 없습니다.",
};

function errorMessage(err: unknown): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return (typeof detail === "string" && ERRORS[detail]) || "저장에 실패했습니다. 입력값을 확인해주세요.";
}

/** 현금 등 명세서에 없는 지출·수입 직접 입력. */
export function ManualEntryForm() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [date, setDate] = useState(todayKST);
  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  const [category, setCategory] = useState("");
  // 직접 입력은 대부분 현금이라 현금이 기본값.
  const [payment, setPayment] = useState("cash");
  const create = useCreateTransaction();
  const methods = usePaymentMethods().data ?? [];
  const custom = useCustomCategories();
  const names = Object.fromEntries(methods.flatMap((m) => (m.name ? [[m.method, m.name]] : [])));

  const amountNum = Number(amount.replace(/[^0-9]/g, ""));
  const canSubmit = amountNum > 0 && merchant.trim().length > 0 && !create.isPending;

  // 버튼은 부모(제목 줄)의 가로 배치에 그대로 놓이고, 폼은 그 아래 한 줄을 다 쓴다.
  const toggle = (
    <Button variant="outline" type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      + 직접 입력
    </Button>
  );
  if (!open) return toggle;

  return (
    <>
    {toggle}
    <form
      className="order-last w-full border border-line rounded p-3 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit) return;
        create.mutate(
          { kind, txn_date: date, amount: amountNum, merchant: merchant.trim(), category: category || null,
            payment_method: payment || null },
          { onSuccess: () => { setAmount(""); setMerchant(""); setCategory(""); } },
        );
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm flex items-center gap-1">
          <input type="radio" name="kind" checked={kind === "expense"} onChange={() => setKind("expense")} />
          지출
        </label>
        <label className="text-sm flex items-center gap-1">
          <input type="radio" name="kind" checked={kind === "income"} onChange={() => setKind("income")} />
          수입
        </label>
        <TextField aria-label="날짜" type="date" value={date} max={todayKST()}
          onChange={(e) => setDate(e.target.value)} />
        <TextField aria-label="금액" inputMode="numeric" placeholder="금액(원)" value={amount}
          onChange={(e) => setAmount(e.target.value)} className="w-32" />
        <TextField aria-label="내용" placeholder="예) 동네 분식" value={merchant} maxLength={100}
          onChange={(e) => setMerchant(e.target.value)} className="flex-1 min-w-[140px]" />
        <Select aria-label="카테고리" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">자동</option>
          {[...CATEGORIES, ...custom.list.map((c) => c.key)].map((c) => (
            <option key={c} value={c}>{categoryLabel(c, custom.names)}</option>
          ))}
        </Select>
        <Select aria-label="결제수단" value={payment} onChange={(e) => setPayment(e.target.value)}>
          {paymentOptions(methods.map((m) => m.method)).map((m) => (
            <option key={m} value={m}>{paymentLabel(m, names)}</option>
          ))}
          <option value="">미지정</option>
        </Select>
        <Button disabled={!canSubmit}>추가</Button>
        <Button variant="text" type="button" onClick={() => setOpen(false)}>닫기</Button>
      </div>
      {create.isSuccess && <p role="status" className="text-sm text-positive">추가됨</p>}
      {create.isError && <ErrorText>{errorMessage(create.error)}</ErrorText>}
    </form>
    </>
  );
}
