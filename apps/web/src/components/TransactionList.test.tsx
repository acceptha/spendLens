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
    category: "coffee",
    auto_category: "coffee",
    user_category_override: null,
    effective_category: "coffee",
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
    expect(screen.getAllByText(/9,500원/)).toHaveLength(2); // 날짜 헤더 합 + 행
    expect(screen.getByText(/\[커피\]/)).toBeInTheDocument();  // no onCategoryChange → 텍스트 칩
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

  it("groups transactions by day with a header per day", () => {
    render(
      <TransactionList
        items={[
          makeTxn({ id: "a", txn_date: "2026-04-28", amount: "9500" }),
          makeTxn({ id: "b", txn_date: "2026-04-28", amount: "500", merchant_raw: "편의점" }),
          makeTxn({ id: "c", txn_date: "2026-04-27", amount: "3000", merchant_raw: "버스" }),
        ]}
      />,
    );
    const day28 = screen.getByRole("region", { name: "2026-04-28 화요일" });
    expect(within(day28).getByText("28")).toBeInTheDocument();
    expect(within(day28).getByText("2026.04")).toBeInTheDocument();
    expect(within(day28).getByText("10,000원")).toBeInTheDocument(); // 그날 지출 합
    expect(within(day28).getAllByRole("listitem")).toHaveLength(2);
    const day27 = screen.getByRole("region", { name: "2026-04-27 월요일" });
    expect(within(day27).getAllByRole("listitem")).toHaveLength(1);
  });

  it("nets cancellations and leaves transfers out of the day total", () => {
    render(
      <TransactionList
        items={[
          makeTxn({ id: "a", amount: "20000" }),
          makeTxn({ id: "b", amount: "-5000", is_canceled: true, merchant_raw: "부분취소" }),
          makeTxn({ id: "c", amount: "100000", merchant_raw: "적금", effective_category: "savings" }),
          makeTxn({ id: "d", amount: "-70000", merchant_raw: "받은이체", effective_category: "transfer" }),
          makeTxn({ id: "e", amount: "-3000000", merchant_raw: "월급", effective_category: "income" }),
        ]}
      />,
    );
    const day = screen.getByRole("region", { name: "2026-04-28 화요일" });
    expect(within(day).getByText("15,000원")).toBeInTheDocument();
    // 헤더 수입 합(이체 제외)과 월급 행, 두 곳에 같은 값이 보인다.
    expect(within(day).getAllByText("+3,000,000원")).toHaveLength(2);
    expect(within(day).getByText("-5,000원")).toBeInTheDocument();
    expect(within(day).getByText("+70,000원")).toBeInTheDocument();
  });

  it("hides the total of the last day when the list is truncated", () => {
    render(
      <TransactionList
        truncated
        items={[
          makeTxn({ id: "a", txn_date: "2026-04-28", amount: "9500" }),
          makeTxn({ id: "c", txn_date: "2026-04-27", amount: "3000", merchant_raw: "버스" }),
        ]}
      />,
    );
    const last = screen.getByRole("region", { name: "2026-04-27 월요일" });
    expect(within(last).getByText("더 보기에 이어짐")).toBeInTheDocument();
    expect(within(last).getAllByText("3,000원")).toHaveLength(1); // 행 금액만
    const first = screen.getByRole("region", { name: "2026-04-28 화요일" });
    expect(within(first).getAllByText("9,500원")).toHaveLength(2);
  });

  it("renders a flat list without day headers when dayHeaders is false", () => {
    render(<TransactionList dayHeaders={false} items={[makeTxn({ txn_time: "15:11:00" })]} />);
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.getAllByText("9,500원")).toHaveLength(1);
    expect(screen.getByText("15:11")).toBeInTheDocument();
  });

  it("marks manually entered transactions", () => {
    render(<TransactionList items={[makeTxn({ source_type: "manual" }), makeTxn({ id: "t2" })]} />);
    expect(screen.getAllByText("직접 입력")).toHaveLength(1);
  });
});
