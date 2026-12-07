import { useEffect, type ReactNode } from "react";
import { Button } from "./Button";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** 내용 상자에 덧붙일 클래스 (폭 등). */
  className?: string;
};

/** 화면 가운데 뜨는 팝업. Esc, 바깥 클릭, "닫기"로 닫힌다. */
export function Dialog({ open, title, onClose, children, className = "" }: Props) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-surface/80 p-4 sm:p-8"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full rounded border border-line-strong bg-surface-raised p-4 shadow-lg ${className}`.trim()}
      >
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-sm text-label-strong">{title}</h2>
          <Button variant="text" size="xs" type="button" onClick={onClose}>닫기</Button>
        </div>
        {children}
      </div>
    </div>
  );
}
