import { describe, it, expect, vi, afterEach } from "vitest";
import { calendarWeeks, currentMonthKST, shiftMonth } from "./month";

describe("currentMonthKST", () => {
  afterEach(() => vi.useRealTimers());
  it("uses Asia/Seoul (UTC 2026-09-30 16:00 = KST 10-01)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-30T16:00:00Z"));
    expect(currentMonthKST()).toBe("2026-10");
  });
});

describe("shiftMonth", () => {
  it("crosses year boundaries in both directions", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-05", 0)).toBe("2026-05");
  });
});

describe("calendarWeeks", () => {
  it("starts weeks on Sunday and pads with empty cells (2026-09 starts on Tuesday)", () => {
    const weeks = calendarWeeks("2026-09");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0].slice(0, 3)).toEqual([null, null, { date: "2026-09-01", day: 1 }]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(30);
    expect(weeks.at(-1)!.at(-1)).toBeNull();
  });
  it("handles leap-year February", () => {
    expect(calendarWeeks("2028-02").flat().filter(Boolean)).toHaveLength(29);
    expect(calendarWeeks("2026-02").flat().filter(Boolean)).toHaveLength(28);
  });
});
