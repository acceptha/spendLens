import type { ReactNode } from "react";

/** 폼 바로 아래에 붙는 한 줄 오류 문구. */
export function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="text-sm text-negative">{children}</p>;
}
