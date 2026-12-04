import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { TransactionList, type Txn } from "./TransactionList";

function makeTxn(overrides: Partial<Txn>): Txn {
  return {
    id: "t1",
    txn_date: "2026-04-28",
    txn_time: null,
    amount: "9500.00",
    merchant_raw: "스타벅스 강남대로점",
    category: "snack",
    auto_category: "snack",
    user_category_override: null,
    effective_category: "snack",
    ...overrides,
  };
}

describe("TransactionList", () => {
  it("renders empty list without error", () => {
    render(<TransactionList items={[]} />);
    expect(screen.getByTestId("txn-list").children.length).toBe(0);
  });

  it("renders merchant and amount", () => {
    const items: Txn[] = [makeTxn({})];
    render(<TransactionList items={items} />);
    expect(screen.getByText(/스타벅스/)).toBeInTheDocument();
    expect(screen.getAllByText(/9,500원/)).toHaveLength(2); // 월 헤더 합 + 행
    expect(screen.getByText(/\[간식\]/)).toBeInTheDocument();  // no onCategoryChange → 텍스트 칩
  });

  it("shows canceled badge in Korean", () => {
    const items: Txn[] = [
      makeTxn({
        id: "t2",
        txn_date: "2026-04-24",
        amount: "24000",
        merchant_raw: "교보문고",
        category: "entertainment",
        auto_category: "entertainment",
        effective_category: "entertainment",
        is_canceled: true,
      }),
    ];
    render(<TransactionList items={items} />);
    expect(screen.getByText("[취소]")).toBeInTheDocument();
  });

  it("deletes only after the user confirms", () => {
    const onDelete = vi.fn();
    const confirm = vi.spyOn(window, "confirm");
    render(<TransactionList items={[makeTxn({})]} onDelete={onDelete} />);
    const btn = screen.getByRole("button", { name: /삭제: 스타벅스/ });

    confirm.mockReturnValueOnce(false);
    fireEvent.click(btn);
    expect(onDelete).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    fireEvent.click(btn);
    expect(onDelete).toHaveBeenCalledWith("t1");
    confirm.mockRestore();
  });

  it("hides the delete button when onDelete is not given (guest)", () => {
    render(<TransactionList items={[makeTxn({})]} />);
    expect(screen.queryByRole("button", { name: /삭제/ })).toBeNull();
  });

  it("puts each month in its own card with a table of its transactions", () => {
    render(
      <TransactionList
        items={[
          makeTxn({ id: "a", txn_date: "2026-04-28", amount: "9500" }),
          makeTxn({ id: "b", txn_date: "2026-04-28", amount: "500", merchant_raw: "편의점" }),
          makeTxn({ id: "c", txn_date: "2026-03-31", amount: "3000", merchant_raw: "버스" }),
        ]}
      />,
    );
    const april = screen.getByRole("region", { name: "2026년 4월" });
    expect(within(april).getByRole("heading", { name: "2026년 4월" })).toBeInTheDocument();
    expect(within(april).getByText("지출 10,000원")).toBeInTheDocument(); // 그 달 지출 합
    const table = within(april).getByRole("table", { name: "2026년 4월 거래" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent))
      .toEqual(["날짜", "가맹점", "카테고리", "결제수단", "금액"]);
    expect(within(table).getAllByRole("row")).toHaveLength(3); // 머리글 + 2건
    const march = screen.getByRole("region", { name: "2026년 3월" });
    expect(within(march).getByText("지출 3,000원")).toBeInTheDocument();
    expect(within(march).getAllByRole("row")).toHaveLength(2);
  });

  it("writes the date only on the first row of each day", () => {
    render(
      <TransactionList
        items={[
          makeTxn({ id: "a", txn_date: "2026-04-28" }),
          makeTxn({ id: "b", txn_date: "2026-04-28", merchant_raw: "편의점" }),
          makeTxn({ id: "c", txn_date: "2026-04-27", merchant_raw: "버스" }),
        ]}
      />,
    );
    const shown = screen.getAllByText("28 (화)");
    expect(shown).toHaveLength(2);
    expect(shown.filter((el) => !el.classList.contains("sr-only"))).toHaveLength(1);
    expect(screen.getByText("27 (월)")).not.toHaveClass("sr-only");
  });

  it("nets cancellations and leaves transfers and savings out of the month total", () => {
    render(
      <TransactionList
        items={[
          makeTxn({ id: "a", amount: "20000" }),
          makeTxn({ id: "b", amount: "-5000", is_canceled: true, merchant_raw: "부분취소" }),
          makeTxn({ id: "c", amount: "100000", merchant_raw: "카드대금", effective_category: "card_payment" }),
          makeTxn({ id: "d", amount: "-70000", merchant_raw: "내 계좌", effective_category: "own_transfer" }),
          makeTxn({ id: "e", amount: "-3000000", merchant_raw: "월급", effective_category: "salary" }),
        ]}
      />,
    );
    const month = screen.getByRole("region", { name: "2026년 4월" });
    expect(within(month).getByText("지출 15,000원")).toBeInTheDocument();
    expect(within(month).getByText("수입 +3,000,000원")).toBeInTheDocument(); // 내 계좌 이체 제외
    expect(within(month).getByText("합계 +2,985,000원")).toBeInTheDocument();
    expect(within(month).getByText("+3,000,000원")).toBeInTheDocument(); // 월급 행
    expect(within(month).getByText("-5,000원")).toBeInTheDocument();
    expect(within(month).getByText("+70,000원")).toBeInTheDocument();
  });

  it("hides the total of the last month when the list is truncated", () => {
    render(
      <TransactionList
        truncated
        items={[
          makeTxn({ id: "a", txn_date: "2026-04-28", amount: "9500" }),
          makeTxn({ id: "c", txn_date: "2026-03-31", amount: "3000", merchant_raw: "버스" }),
        ]}
      />,
    );
    const last = screen.getByRole("region", { name: "2026년 3월" });
    expect(within(last).getByText("더 보기에 이어짐")).toBeInTheDocument();
    expect(within(last).queryByText(/^지출 /)).toBeNull();
    const first = screen.getByRole("region", { name: "2026년 4월" });
    expect(within(first).getByText("지출 9,500원")).toBeInTheDocument();
  });

  it("renders one table without month cards when monthHeaders is false", () => {
    render(<TransactionList monthHeaders={false} items={[makeTxn({ txn_time: "15:11:00" })]} />);
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByText(/^지출 /)).toBeNull();
    expect(screen.getByRole("table", { name: "거래 목록" })).toBeInTheDocument();
    expect(screen.getByText("15:11")).toBeInTheDocument();
  });

  it("adds a delete column only when onDelete is given", () => {
    const { rerender } = render(<TransactionList items={[makeTxn({})]} />);
    expect(screen.getAllByRole("columnheader")).toHaveLength(5);
    rerender(<TransactionList items={[makeTxn({})]} onDelete={() => {}} />);
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
  });

  it("marks manually entered transactions", () => {
    render(<TransactionList items={[makeTxn({ source_type: "manual" }), makeTxn({ id: "t2" })]} />);
    expect(screen.getAllByText("직접 입력")).toHaveLength(1);
  });

  it("shows a custom category by name, in the chip and in the read-only label", () => {
    const custom = [{ key: "custom:aaaaaaaaaaaa", name: "반려동물" }];
    const items = [makeTxn({
      effective_category: "custom:aaaaaaaaaaaa", user_category_override: "custom:aaaaaaaaaaaa",
    })];
    const { rerender } = render(<TransactionList items={items} customCategories={custom} />);
    expect(screen.getByText("[반려동물]")).toBeInTheDocument();
    rerender(
      <TransactionList items={items} customCategories={custom} onCategoryChange={() => {}} />,
    );
    expect(screen.getByRole("button", { name: "카테고리: 반려동물" })).toBeInTheDocument();
  });

  it("labels each spending transaction as fixed or variable cost by its category", () => {
    const gym = { key: "custom:aaaaaaaaaaaa", name: "헬스장", cost_type: "fixed" as const };
    const row = (id: string, category: string) =>
      makeTxn({ id, category, auto_category: category, effective_category: category });
    render(
      <TransactionList
        customCategories={[gym]}
        items={[row("a", "snack"), row("b", "telecom"), row("c", gym.key), row("d", "salary")]}
      />,
    );
    const cells = screen.getAllByRole("row").slice(1).map((r) => r.textContent ?? "");
    expect(cells[0]).toContain("변동비");
    expect(cells[1]).toContain("고정비");
    expect(cells[2]).toContain("고정비");   // 추가 카테고리는 사용자가 고른 값
    expect(cells[3]).not.toMatch(/고정비|변동비/);
    expect(cells[3]).toContain("수입");   // 수입은 지출이 아니다
  });
});
