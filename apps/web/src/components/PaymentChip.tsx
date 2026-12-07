import { useState, useRef, useEffect } from "react";
import { paymentLabel, type PaymentNames } from "../lib/paymentMethods";

type Props = {
  /** 현재 결제수단 키 */
  method: string;
  /** 사용자가 직접 지정한 값인지 — 지정했으면 "자동으로 되돌리기"를 보여준다 */
  isOverridden: boolean;
  /** 고를 수 있는 결제수단 키들 */
  options: string[];
  names: PaymentNames;
  /** null = 자동값으로 되돌리기 */
  onChange: (method: string | null) => void;
};

/** 거래의 결제수단(현금·계좌이체·어떤 카드) 표시 겸 변경. 카테고리 칩과 같은 조작 방식. */
export function PaymentChip({ method, isOverridden, options, names, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  function pick(next: string | null) {
    setOpen(false);
    if (next !== method) onChange(next);
  }

  const label = paymentLabel(method, names);
  const itemCls = "block w-full text-left px-3 py-1 text-xs hover:bg-surface-hover whitespace-nowrap";

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`결제수단: ${label}`}
        className="border border-line-strong bg-surface-raised hover:border-line-emphasis text-label-neutral text-xs px-2.5 py-0.5 rounded-full"
      >
        {label}{isOverridden ? "•" : ""} ▾
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 bg-surface-raised border border-line rounded shadow-xl z-10 max-h-60 overflow-y-auto">
          {options.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => pick(m)}
              className={`${itemCls} ${m === method ? "text-primary-label" : "text-label"}`}
            >
              {m === method ? "✓ " : "  "}{paymentLabel(m, names)}
            </button>
          ))}
          {isOverridden && (
            <button
              type="button"
              onClick={() => pick(null)}
              className={`${itemCls} text-label-alt border-t border-line`}
            >
              자동으로 되돌리기
            </button>
          )}
        </div>
      )}
    </div>
  );
}
