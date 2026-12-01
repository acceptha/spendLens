import { useEffect, type ReactNode } from "react";

type Tone = "positive" | "negative";

// 상태는 색만으로 구분하지 않는다 — 배지 문구("완료"/"실패")를 함께 둔다.
const BADGE: Record<Tone, { text: string; className: string }> = {
  positive: { text: "완료", className: "text-positive" },
  negative: { text: "실패", className: "text-negative" },
};

/** 화면 하단에 잠깐 떠서 작업 결과를 알리는 알림. 일정 시간 뒤 스스로 닫히고, 직접 닫을 수도 있다.
 *  positive = 완료(role=status), negative = 실패(role=alert, 읽을 시간을 더 준다). */
export function Toast({ tone = "positive", children, onClose, duration }: {
  tone?: Tone;
  children: ReactNode;
  onClose: () => void;
  /** 자동으로 닫히기까지(ms). 기본: 완료 5초, 실패 8초. */
  duration?: number;
}) {
  const ms = duration ?? (tone === "negative" ? 8000 : 5000);
  useEffect(() => {
    const timer = setTimeout(onClose, ms);
    return () => clearTimeout(timer);
  }, [onClose, ms, children]);

  const badge = BADGE[tone];
  return (
    <div className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 pointer-events-none">
      <div
        role={tone === "negative" ? "alert" : "status"}
        className="pointer-events-auto flex items-start gap-3 max-w-md w-full bg-surface-raised border border-line-strong rounded-lg shadow-lg p-3 text-sm"
      >
        <span className={`${badge.className} font-medium whitespace-nowrap`}>{badge.text}</span>
        <span className="flex-1 min-w-0 break-words text-label">{children}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="알림 닫기"
          className="text-label-alt hover:text-label-strong shrink-0"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
