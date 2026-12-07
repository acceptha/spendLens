import type { ButtonHTMLAttributes } from "react";

type Variant = "solid" | "outline" | "text";
type Size = "xs" | "sm" | "lg";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** solid = 주요 액션(채움), outline = 주요 액션 옆의 두 번째 액션(테두리), text = 보조 액션(글자만). */
  variant?: Variant;
  size?: Size;
  /** 요청 진행 중 — 비활성 처리하고 aria-busy로 알린다. 문구는 호출부가 바꾼다. */
  loading?: boolean;
};

const VARIANT: Record<Variant, Record<Size, string>> = {
  solid: {
    xs: "bg-primary text-primary-on hover:bg-primary-strong rounded px-3 py-1.5 text-xs font-medium",
    sm: "bg-primary text-primary-on hover:bg-primary-strong rounded px-3.5 py-2 text-sm font-medium",
    lg: "bg-primary text-primary-on hover:bg-primary-strong rounded px-4 py-3 text-base font-medium",
  },
  outline: {
    xs: "border border-line-strong bg-surface-raised text-label hover:border-line-emphasis hover:text-label-strong rounded px-3 py-1.5 text-xs",
    sm: "border border-line-strong bg-surface-raised text-label hover:border-line-emphasis hover:text-label-strong rounded px-3.5 py-2 text-sm",
    lg: "border border-line-strong bg-surface-raised text-label hover:border-line-emphasis hover:text-label-strong rounded px-4 py-3 text-base",
  },
  text: {
    xs: "text-label-alt hover:text-label-strong text-xs",
    sm: "text-label-alt hover:text-label-strong text-sm",
    lg: "text-label-alt hover:text-label-strong text-base",
  },
};

export function Button({
  variant = "solid", size = "sm", loading = false, disabled, className = "", ...rest
}: Props) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${VARIANT[variant][size]} disabled:opacity-50 ${className}`.trim()}
    />
  );
}
