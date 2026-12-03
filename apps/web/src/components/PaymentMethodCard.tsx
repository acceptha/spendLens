import { useState } from "react";
import { Card, Title } from "@tremor/react";
import { formatWon } from "../lib/format";
import { isCard, paymentBaseLabel } from "../lib/paymentMethods";
import { useByPaymentMethod, useSavePaymentMethodName } from "../lib/queries";
import { Button } from "./ui/Button";
import { ErrorText } from "./ui/ErrorText";
import { TextField } from "./ui/TextField";

const NAME_MAX_LENGTH = 30; // 서버(app/transactions/payment.py)와 같은 값

/** 대시보드: 결제수단별(카드별·현금·계좌이체) 지출. 카드는 여기서 이름을 붙인다. */
export function PaymentMethodCard({ month }: { month: string | undefined }) {
  const query = useByPaymentMethod(month);
  const saveName = useSavePaymentMethodName();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const rows = query.data ?? [];
  const total = rows.reduce((sum, r) => sum + Number(r.amount), 0);

  function startEdit(method: string, name: string | null) {
    saveName.reset();
    setEditing(method);
    setDraft(name ?? "");
  }

  function submit(method: string) {
    saveName.mutate(
      { method, name: draft.trim() || null },
      { onSuccess: () => setEditing(null) },
    );
  }

  return (
    <Card>
      <Title>결제수단별 지출</Title>
      <p className="text-xs text-label-alt mt-1">
        카드는 이름을 붙여 구분할 수 있습니다. 거래의 결제수단은 거래내역에서 바꿉니다.
      </p>
      <ul className="text-sm text-label-neutral space-y-2 mt-3">
        {rows.length === 0 ? (
          <li className="text-label-alt">데이터 없음</li>
        ) : (
          rows.map((r) => {
            const base = paymentBaseLabel(r.method);
            const share = total > 0 ? Math.round((Number(r.amount) / total) * 100) : 0;
            return (
              <li key={r.method}>
                {editing === r.method ? (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(e) => { e.preventDefault(); submit(r.method); }}
                  >
                    <TextField
                      aria-label={`${base} 이름`}
                      placeholder={base}
                      value={draft}
                      maxLength={NAME_MAX_LENGTH}
                      onChange={(e) => setDraft(e.target.value)}
                      className="flex-1 min-w-[120px]"
                      autoFocus
                    />
                    <Button size="xs" loading={saveName.isPending}>저장</Button>
                    <Button variant="text" size="xs" type="button" onClick={() => setEditing(null)}>
                      취소
                    </Button>
                  </form>
                ) : (
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {r.name ?? base}
                      {r.name && <span className="ml-2 text-xs text-label-alt">{base}</span>}
                      {isCard(r.method) && r.method !== "card" && (
                        <Button
                          variant="text" size="xs" className="ml-2"
                          onClick={() => startEdit(r.method, r.name)}
                          aria-label={`${r.name ?? base} 이름 바꾸기`}
                        >
                          {r.name ? "이름 변경" : "이름 붙이기"}
                        </Button>
                      )}
                    </span>
                    <span className="whitespace-nowrap tabular-nums">
                      {formatWon(r.amount)}
                      <span className="ml-2 text-xs text-label-alt">{share}% · {r.count}건</span>
                    </span>
                  </div>
                )}
              </li>
            );
          })
        )}
      </ul>
      {saveName.isError && <ErrorText>이름을 저장하지 못했습니다.</ErrorText>}
    </Card>
  );
}
