import type { ReactNode } from "react";

type Tone = "negative" | "info";

const TONE: Record<Tone, string> = {
  negative: "bg-negative-surface/30 border-negative-line text-negative-on",
  info: "bg-info-surface/50 border-info-line text-info-on",
};

/** 화면 단위 알림 박스. negative = 불러오기 실패(role=alert), info = 제안·안내(role=status). */
export function Alert({ tone = "negative", className = "", children }: {
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "negative" ? "alert" : "status"}
      className={`${TONE[tone]} border text-sm rounded p-3 ${className}`.trim()}
    >
      {children}
    </div>
  );
}
