/** 원화 표기. 음수는 부호를 기호 앞에 둔다: -₩12,950 (₩-12,950 아님). */
export function formatWon(value: number | string): string {
  const n = Number(value);
  return `${n < 0 ? "-" : ""}₩${Math.abs(n).toLocaleString()}`;
}

/** 조사 '(으)로' 중 맞는 쪽: 받침 있으면 '으로', 없거나 ㄹ받침이면 '로'. 한글이 아니면 '로'. */
export function ro(word: string): "로" | "으로" {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return "로";
  const jong = code % 28;
  return jong === 0 || jong === 8 ? "로" : "으로";
}

/** 달력 칸처럼 좁은 곳용 금액. 100만 미만은 그대로(156,000), 이상은 만 단위(265만).
 *  정확한 값은 호출부가 따로(aria-label·상세 목록) 보여준다. */
export function formatCompactAmount(value: number | string): string {
  const n = Number(value);
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs < 1_000_000) return `${sign}${abs.toLocaleString()}`;
  return `${sign}${Math.round(abs / 10_000).toLocaleString()}만`;
}
