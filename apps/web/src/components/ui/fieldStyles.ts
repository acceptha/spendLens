export type FieldSize = "sm" | "lg";

const BASE = "bg-surface-raised border border-line-strong rounded";

/** TextField·Select가 공유하는 입력 컨트롤 모양. sm = 필터·인라인 폼, lg = 로그인 등 단독 폼. */
export const FIELD: Record<FieldSize, string> = {
  sm: `${BASE} px-3 py-2 text-sm`,
  lg: `${BASE} px-4 py-3`,
};
