// 카테고리 키(API·DB 값) → 화면 표시용 한글 라벨. 키는 백엔드 rulebook/cost_type과 동기화.
export const CATEGORY_LABELS: Record<string, string> = {
  housing: "주거",
  telecom: "통신",
  insurance: "보험",
  subscription: "구독",
  savings: "저축",
  food: "식비",
  snack: "간식",
  groceries: "장보기",
  transport: "교통",
  health: "의료",
  entertainment: "여가",
  shopping: "쇼핑",
  sent: "보낸 돈",
  unknown: "미분류",
  salary: "월급",
  allowance: "용돈",
  side_income: "부수입",
  received: "받은 돈",
  card_payment: "카드대금",
  own_transfer: "내 계좌 이체",
};

/** 기본 카테고리 — 고르는 목록(칩·필터·직접 입력)에 나오는 순서.
 *  자주 고르는 지출(변동비 → 고정비)이 먼저, 그다음 수입, 합계 제외가 마지막. */
export const BUILTIN_CATEGORIES = [
  "food", "snack", "groceries", "transport", "health",
  "entertainment", "shopping", "sent", "unknown",
  "housing", "telecom", "insurance", "subscription", "savings",
  "salary", "allowance", "side_income", "received",
  "card_payment", "own_transfer",
] as const;

/** 고정비/변동비 — 카테고리가 정한다(거래마다 따로 지정하지 않는다). */
export type CostType = "fixed" | "variable";
export const COST_TYPE_LABELS: Record<CostType, string> = { fixed: "고정비", variable: "변동비" };

/** 카테고리의 큰 갈래: 수입 / 지출(변동비·고정비) / 합계 제외. */
export type CategoryKind = CostType | "income" | "excluded";
/** 고르는 목록의 묶음 제목. */
export const KIND_LABELS: Record<CategoryKind, string> = {
  variable: "지출 · 변동비",
  fixed: "지출 · 고정비",
  income: "수입",
  excluded: "합계 제외",
};

/** 거래 한 줄에 붙는 대분류 이름. */
export const KIND_SHORT_LABELS: Record<CategoryKind, string> = {
  variable: "변동비", fixed: "고정비", income: "수입", excluded: "합계 제외",
};

/** 고정비인 기본 카테고리 (서버 app/categorization/cost_type.py와 같은 값). 나머지 지출 카테고리는 변동비. */
export const FIXED_CATEGORIES = ["housing", "telecom", "insurance", "subscription", "savings"];
/** 수입 카테고리 (서버 INCOME_CATEGORIES). */
export const INCOME_CATEGORIES = ["salary", "allowance", "side_income", "received"];
/** 두 번 집계되는 돈 — 지출·수입 합계에서 뺀다 (서버 NON_SPENDING_CATEGORIES). */
export const EXCLUDED_CATEGORIES = ["card_payment", "own_transfer"];

/** 사용자가 추가한 카테고리. key는 서버가 만든 'custom:<12 hex>'.
 *  cost_type은 만들 때 사용자가 고른다(없으면 변동비). */
export type CustomCategory = { key: string; name: string; cost_type?: CostType; count?: number };
/** 추가 카테고리 키 → 이름. */
export type CategoryNames = Record<string, string>;

export const CATEGORY_NAME_MAX_LENGTH = 20; // 서버(app/categories/service.py)와 같은 값

export function isCustomCategory(key: string): boolean {
  return key.startsWith("custom:");
}

/** 카테고리의 큰 갈래. 추가 카테고리는 모두 지출이고 고정비/변동비를 사용자가 고른다. */
export function categoryKind(key: string, custom: CustomCategory[] = []): CategoryKind {
  if (INCOME_CATEGORIES.includes(key)) return "income";
  if (EXCLUDED_CATEGORIES.includes(key)) return "excluded";
  if (FIXED_CATEGORIES.includes(key)) return "fixed";
  return custom.find((c) => c.key === key)?.cost_type ?? "variable";
}

/** 카테고리의 고정비/변동비. 지출이 아닌 카테고리(수입, 합계 제외)는 null. */
export function costType(key: string, custom: CustomCategory[] = []): CostType | null {
  const kind = categoryKind(key, custom);
  return kind === "fixed" || kind === "variable" ? kind : null;
}

const KIND_ORDER: CategoryKind[] = ["variable", "fixed", "income", "excluded"];

/** 고르는 목록(칩·필터)을 지출 · 변동비 / 지출 · 고정비 / 수입 / 합계 제외로 묶는다.
 *  묶음 안에서는 기본 카테고리가 먼저, 추가 카테고리는 추가한 순서. 빈 묶음은 뺀다.
 *  hidden은 사용자가 삭제한 기본 카테고리 — 목록에서 뺀다. */
export function categoryGroups(
  custom: CustomCategory[] = [], hidden: string[] = [],
): { kind: CategoryKind; label: string; keys: string[] }[] {
  const keys = allCategories(custom, hidden);
  return KIND_ORDER
    .map((kind) => ({
      kind, label: KIND_LABELS[kind], keys: keys.filter((k) => categoryKind(k, custom) === kind),
    }))
    .filter((g) => g.keys.length > 0);
}

/** 카테고리 추가·수정 요청이 실패한 이유를 사용자에게 보여줄 문장으로. */
export function categoryErrorMessage(err: unknown): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (detail === "DUPLICATE_CATEGORY_NAME") return "같은 이름의 카테고리가 이미 있습니다.";
  if (typeof detail === "object" && detail !== null
      && (detail as { error?: string }).error === "CATEGORY_LIMIT_REACHED") {
    return `카테고리는 ${(detail as { limit?: number }).limit ?? ""}개까지 추가할 수 있습니다.`;
  }
  return "저장하지 못했습니다. 잠시 후 다시 시도해주세요.";
}

export function categoryNames(custom: CustomCategory[]): CategoryNames {
  return Object.fromEntries(custom.map((c) => [c.key, c.name]));
}

/** 고를 수 있는 전체 카테고리 키: 기본(삭제한 것 제외) + 추가(추가한 순서). */
export function allCategories(custom: CustomCategory[] = [], hidden: string[] = []): string[] {
  return [
    ...BUILTIN_CATEGORIES.filter((k) => !hidden.includes(k)),
    ...custom.map((c) => c.key),
  ];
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

/** 예산을 걸 수 있는 기본 카테고리 — 수입과 합계 제외(카드대금·내 계좌 이체)는 뺀다 (서버와 동일).
 *  추가 카테고리는 모두 지출 카테고리라 예산을 걸 수 있다(budgetableCategories). */
export const BUDGETABLE_CATEGORIES = Object.keys(CATEGORY_LABELS).filter(
  (k) => !INCOME_CATEGORIES.includes(k) && !EXCLUDED_CATEGORIES.includes(k),
);

export function budgetableCategories(
  custom: CustomCategory[] = [], hidden: string[] = [],
): string[] {
  return [
    ...BUDGETABLE_CATEGORIES.filter((k) => !hidden.includes(k)),
    ...custom.map((c) => c.key),
  ];
}

export function budgetLabel(key: string, names: CategoryNames = {}): string {
  return key === TOTAL_KEY ? "총 지출" : categoryLabel(key, names);
}
