// 카테고리 키(API·DB 값) → 화면 표시용 한글 라벨. 키는 백엔드 rulebook/essential과 동기화.
export const CATEGORY_LABELS: Record<string, string> = {
  housing: "주거",
  utilities: "공과금",
  telecom: "통신",
  groceries: "장보기",
  health: "의료",
  insurance: "보험",
  transport: "교통",
  lunch: "점심",
  dinner: "저녁",
  coffee: "커피",
  snack_late: "간식·야식",
  subscription: "구독",
  entertainment: "여가",
  shopping: "쇼핑",
  savings: "저축",
  income: "수입",
  transfer: "이체",
  etc: "기타",
  unknown: "미분류",
};

/** 기본 카테고리 — 고르는 목록(칩·필터·직접 입력)에 나오는 순서. */
export const BUILTIN_CATEGORIES = [
  "coffee", "lunch", "dinner", "snack_late",
  "groceries", "transport", "telecom",
  "subscription", "entertainment", "health",
  "shopping", "utilities", "etc", "unknown",
  "savings", "insurance", "income", "transfer", "housing",
] as const;

/** 사용자가 추가한 카테고리. key는 서버가 만든 'custom:<12 hex>'. */
export type CustomCategory = { key: string; name: string };
/** 추가 카테고리 키 → 이름. */
export type CategoryNames = Record<string, string>;

export const CATEGORY_NAME_MAX_LENGTH = 20; // 서버(app/categories/service.py)와 같은 값

export function isCustomCategory(key: string): boolean {
  return key.startsWith("custom:");
}

export function categoryNames(custom: CustomCategory[]): CategoryNames {
  return Object.fromEntries(custom.map((c) => [c.key, c.name]));
}

/** 고를 수 있는 전체 카테고리 키: 기본 + 추가(추가한 순서). */
export function allCategories(custom: CustomCategory[] = []): string[] {
  return [...BUILTIN_CATEGORIES, ...custom.map((c) => c.key)];
}

/** names는 추가 카테고리 이름(useCustomCategories). 이름을 모르는 추가 카테고리는
 *  키를 그대로 보여주지 않는다(목록을 아직 못 받았거나 방금 지워진 경우). */
export function categoryLabel(key: string, names: CategoryNames = {}): string {
  return names[key] ?? CATEGORY_LABELS[key] ?? (isCustomCategory(key) ? "추가 카테고리" : key);
}

/** 라벨 → 키 역조회 (차트 클릭처럼 라벨만 돌려받는 경우). 없으면 입력 그대로. */
export function categoryKey(label: string, names: CategoryNames = {}): string {
  return (
    Object.keys(names).find((k) => names[k] === label)
    ?? Object.keys(CATEGORY_LABELS).find((k) => CATEGORY_LABELS[k] === label)
    ?? label
  );
}

export const TOTAL_KEY = "_total";

/** 예산을 걸 수 있는 기본 카테고리 — 지출 집계에서 빠지는 수입·이체·저축 제외 (서버와 동일).
 *  추가 카테고리는 모두 지출 카테고리라 예산을 걸 수 있다(budgetableCategories). */
export const BUDGETABLE_CATEGORIES = Object.keys(CATEGORY_LABELS).filter(
  (k) => !["income", "transfer", "savings"].includes(k),
);

export function budgetableCategories(custom: CustomCategory[] = []): string[] {
  return [...BUDGETABLE_CATEGORIES, ...custom.map((c) => c.key)];
}

export function budgetLabel(key: string, names: CategoryNames = {}): string {
  return key === TOTAL_KEY ? "총 지출" : categoryLabel(key, names);
}
