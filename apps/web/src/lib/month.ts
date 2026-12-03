/** 이번 달(YYYY-MM), Asia/Seoul 기준 — 서버 예산 "이번 달"과 같은 기준. */
export function currentMonthKST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit",
  }).format(new Date());
}

/** 오늘(YYYY-MM-DD), Asia/Seoul 기준 — 서버의 미래 날짜 검사와 같은 기준. */
export function todayKST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

/** 'YYYY-MM'을 delta개월 옮긴다. shiftMonth("2026-01", -1) → "2025-12". */
export function shiftMonth(month: string, delta: number): string {
  const total = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + delta;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}

/** 달력 한 칸. 그 달에 속하지 않는 앞뒤 빈칸은 null. */
export type CalendarDay = { date: string; day: number } | null;

/** 'YYYY-MM' → 일요일부터 시작하는 주 단위 배열(각 주는 7칸). */
export function calendarWeeks(month: string): CalendarDay[][] {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: CalendarDay[] = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ date: `${month}-${String(day).padStart(2, "0")}`, day });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: CalendarDay[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
