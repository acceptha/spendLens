import { useState } from "react";
import { allCategories, categoryKind, categoryLabel } from "../lib/categories";
import { todayKST } from "../lib/month";
import { paymentLabel, paymentOptions } from "../lib/paymentMethods";
import {
  useBuiltinCategories, useCreateTransaction, useCustomCategories, usePaymentMethods,
} from "../lib/queries";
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

/** 현금 등 명세서에 없는 지출·수입 직접 입력.
 *  여는 버튼은 필터 줄 맨 앞에 있다(거래내역 화면의 "+ 직접 입력"). */
export function ManualEntryForm({ open, onClose }: { open: boolean; onClose: () => void }) {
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
  const { hidden } = useBuiltinCategories();
  const names = Object.fromEntries(methods.flatMap((m) => (m.name ? [[m.method, m.name]] : [])));

  const amountNum = Number(amount.replace(/[^0-9]/g, ""));
  const canSubmit = amountNum > 0 && merchant.trim().length > 0 && !create.isPending;

  if (!open) return null;

  return (
    <form
      aria-label="거래 직접 입력"
      className="mb-4 bg-surface-raised border border-line rounded-lg p-4 space-y-2"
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
          <input type="radio" name="kind" checked={kind === "expense"} onChange={() => { setKind("expense"); setCategory(""); }} />
          지출
        </label>
        <label className="text-sm flex items-center gap-1">
          <input type="radio" name="kind" checked={kind === "income"} onChange={() => { setKind("income"); setCategory(""); }} />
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
          {/* 수입이면 수입 카테고리만, 지출이면 그 밖의 카테고리만 고른다. */}
          {allCategories(custom.list, hidden)
            .filter((c) => (categoryKind(c, custom.list) === "income") === (kind === "income"))
            .map((c) => (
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
        <Button variant="text" type="button" onClick={onClose}>닫기</Button>
      </div>
      {create.isSuccess && <p role="status" className="text-sm text-positive">추가됨</p>}
      {create.isError && <ErrorText>{errorMessage(create.error)}</ErrorText>}
    </form>
  );
}
