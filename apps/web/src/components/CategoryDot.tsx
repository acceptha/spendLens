import type { CustomCategory } from "../lib/categories";
import { categoryColor, categoryDotClass } from "../lib/categoryColors";

/** 카테고리 고정 색의 작은 점. 장식이라 스크린리더에는 숨긴다 — 이름은 항상 옆에 글자로 둔다. */
export function CategoryDot({ category, custom, className = "" }: {
  category: string;
  custom?: CustomCategory[];
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-color={categoryColor(category, custom)}
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${categoryDotClass(category, custom)} ${className}`.trim()}
    />
  );
}
