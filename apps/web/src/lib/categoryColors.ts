import { isCustomCategory, type CustomCategory } from "./categories";

// 카테고리마다 고정 색 하나 — 칩·필터·도넛·추이 그래프가 같은 색을 쓴다.
// 값은 Tailwind 팔레트 이름(데이터 표현 색, CLAUDE.md §10의 예외)이고 Tremor 차트의 colors에도 그대로 넣는다.
// tailwind.config.js의 safelist에 있는 색만 쓴다(동적 클래스가 purge되지 않게).
// 한 화면에 자주 같이 나오는 것끼리(식비 계열 등)는 색상환에서 떨어뜨렸고,
// 합계에서 빠지는 것(카드대금·내 계좌 이체)과 미분류·받은 돈은 회색 계열.
export const CATEGORY_COLORS: Record<string, string> = {
  food: "sky",
  snack: "amber",
  groceries: "lime",
  transport: "teal",
  telecom: "indigo",
  subscription: "fuchsia",
  entertainment: "pink",
  health: "red",
  shopping: "orange",
  housing: "blue",
  insurance: "emerald",
  savings: "yellow",
  sent: "rose",
  salary: "green",
  allowance: "cyan",
  side_income: "violet",
  received: "slate",
  card_payment: "gray",
  own_transfer: "stone",
  unknown: "zinc",
};

// 추가 카테고리는 추가한 순서대로 이 목록에서 돌려 쓴다. 기본 카테고리가 안 쓰는 purple이 처음.
const CUSTOM_COLORS = [
  "purple", "cyan", "orange", "lime", "pink", "sky", "amber", "violet", "emerald", "rose",
];
const FALLBACK = "zinc";

/** 카테고리의 색(Tailwind 팔레트 이름). custom은 추가 카테고리 목록(추가한 순서). */
export function categoryColor(key: string, custom: CustomCategory[] = []): string {
  const builtin = CATEGORY_COLORS[key];
  if (builtin) return builtin;
  if (!isCustomCategory(key)) return FALLBACK;
  const index = custom.findIndex((c) => c.key === key);
  return index < 0 ? FALLBACK : CUSTOM_COLORS[index % CUSTOM_COLORS.length];
}

/** 색 점(CategoryDot)의 배경 클래스. */
export function categoryDotClass(key: string, custom: CustomCategory[] = []): string {
  return `bg-${categoryColor(key, custom)}-500`;
}
