// 결제수단 키(API·DB 값) → 화면 표시. 키 형식은 백엔드 app/transactions/payment.py와 동기화:
//   cash | transfer | card | card:<카드사>:<끝4자리> | unknown

/** 사용자가 붙인 이름. 결제수단 키 → 이름 */
export type PaymentNames = Record<string, string>;

const ISSUER_LABELS: Record<string, string> = {
  woori: "우리카드",
  samsung: "삼성카드",
  hana: "하나카드",
};

const BASE_LABELS: Record<string, string> = {
  cash: "현금",
  transfer: "계좌이체",
  card: "카드(기타)",
  unknown: "미지정",
};

export function isCard(method: string): boolean {
  return method === "card" || method.startsWith("card:");
}

/** 이름과 무관한 기본 표기: "우리카드 6247", "현금". */
export function paymentBaseLabel(method: string): string {
  if (BASE_LABELS[method]) return BASE_LABELS[method];
  const [kind, issuer = "", last4 = ""] = method.split(":");
  if (kind !== "card") return method;
  return `${ISSUER_LABELS[issuer] ?? issuer} ${last4}`.trim() || BASE_LABELS.card;
}

/** 화면 표기 — 사용자가 붙인 이름이 있으면 그 이름. */
export function paymentLabel(method: string, names: PaymentNames = {}): string {
  return names[method] ?? paymentBaseLabel(method);
}

/** 사용자가 고를 수 있는 결제수단: 현금·계좌이체 + 거래에 나온 카드들 + 카드(기타). */
export function paymentOptions(usedMethods: string[]): string[] {
  const cards = usedMethods.filter((m) => m.startsWith("card:")).sort();
  return ["cash", "transfer", ...cards, "card"];
}
