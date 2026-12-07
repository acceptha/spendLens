import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CalendarGrid } from "./CalendarGrid";

const DAYS = [
  { date: "2026-09-04", expense: "156000.00", income: "117000.00", count: 3 },
  { date: "2026-09-17", expense: "2650000.00", income: "0", count: 1 },
  { date: "2026-09-20", expense: "0", income: "0", count: 2 }, // 전액 취소된 날
];

function renderGrid(props: Partial<Parameters<typeof CalendarGrid>[0]> = {}) {
  const onSelect = vi.fn();
  render(
    <CalendarGrid
      month="2026-09" days={DAYS} today="2026-09-24" selected={null} onSelect={onSelect}
      {...props}
    />,
  );
  return onSelect;
}

describe("CalendarGrid", () => {
  it("renders one button per day of the month", () => {
    renderGrid();
    expect(screen.getAllByRole("button")).toHaveLength(30);
  });

  it("describes expense and income in the day's label", () => {
    renderGrid();
    expect(
      screen.getByRole("button", { name: "9월 4일, 지출 156,000원, 수입 117,000원, 합계 −39,000원" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "9월 5일, 거래 없음" })).toBeInTheDocument();
  });

  it("shows income with a plus sign so it is not told apart by color alone", () => {
    renderGrid();
    const cell = screen.getByRole("button", { name: /9월 4일/ });
    expect(cell).toHaveTextContent("+117,000");
    expect(cell).toHaveTextContent("−156,000");
    expect(cell).toHaveTextContent("−39,000");   // 그날 합계
  });

  it("shows only the expense line on a day without income", () => {
    renderGrid();
    const cell = screen.getByRole("button", { name: /9월 17일/ });
    expect(cell).toHaveTextContent("−2,650,000");
    expect(cell).not.toHaveTextContent("+");
  });

  it("shows no amount for a day whose spending nets to zero", () => {
    renderGrid();
    expect(screen.getByRole("button", { name: /9월 20일/ })).toHaveTextContent(/^20$/);
  });

  it("marks today and the selected day", () => {
    renderGrid({ selected: "2026-09-17" });
    expect(screen.getByRole("button", { name: /9월 24일, 오늘/ })).toHaveAttribute(
      "aria-current", "date",
    );
    expect(screen.getByRole("button", { name: /9월 17일/ })).toHaveAttribute(
      "aria-pressed", "true",
    );
  });

  it("calls onSelect with the clicked date", () => {
    const onSelect = renderGrid();
    fireEvent.click(screen.getByRole("button", { name: /9월 17일/ }));
    expect(onSelect).toHaveBeenCalledWith("2026-09-17");
  });
});
