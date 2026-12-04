import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithClient } from "../test/renderWithClient";

const { createMock, methodsMock } = vi.hoisted(() => ({ createMock: vi.fn(), methodsMock: vi.fn() }));
vi.mock("../lib/api", () => ({
  createTransaction: createMock, fetchPaymentMethods: methodsMock, api: {},
  fetchCategories: vi.fn().mockResolvedValue([{ key: "custom:aaaaaaaaaaaa", name: "반려동물" }]),
  fetchBuiltinCategories: vi.fn().mockResolvedValue([
    { key: "shopping", hidden: true, deletable: true, count: 0 },
  ]),
}));
vi.mock("../lib/month", () => ({ todayKST: () => "2026-10-20", currentMonthKST: () => "2026-10" }));

import { ManualEntryForm } from "./ManualEntryForm";

function open(onClose = () => {}) {
  return renderWithClient(<ManualEntryForm open onClose={onClose} />);
}

describe("ManualEntryForm", () => {
  beforeEach(() => {
    createMock.mockReset().mockResolvedValue({ id: "n1" });
    methodsMock.mockReset().mockResolvedValue([
      { method: "card:woori:6247", name: "생활비 카드", count: 3 },
    ]);
  });

  it("submits an expense with today's date and auto category by default", async () => {
    open();
    fireEvent.change(screen.getByLabelText("금액"), { target: { value: "4,500" } });
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "동네 분식" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({
      kind: "expense", txn_date: "2026-10-20", amount: 4500, merchant: "동네 분식", category: null,
      payment_method: "cash", // 직접 입력의 기본 결제수단은 현금
    }));
    expect(await screen.findByText("추가됨")).toBeInTheDocument();
    expect(screen.getByLabelText("금액")).toHaveValue("");
    expect(screen.getByLabelText("내용")).toHaveValue("");
  });

  it("submits income with a chosen category", async () => {
    open();
    fireEvent.click(screen.getByLabelText("수입"));
    fireEvent.change(screen.getByLabelText("날짜"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("금액"), { target: { value: "50000" } });
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "용돈" } });
    fireEvent.change(screen.getByLabelText("카테고리"), { target: { value: "allowance" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({
      kind: "income", txn_date: "2026-10-01", amount: 50000, merchant: "용돈", category: "allowance",
      payment_method: "cash",
    }));
  });

  it("submits the chosen payment method, offering the user's named cards", async () => {
    open();
    const select = screen.getByLabelText("결제수단");
    await screen.findByRole("option", { name: "생활비 카드" });
    fireEvent.change(select, { target: { value: "card:woori:6247" } });
    fireEvent.change(screen.getByLabelText("금액"), { target: { value: "12000" } });
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "약국" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ payment_method: "card:woori:6247" }),
    ));
  });

  it("blocks submit until amount and description are filled", () => {
    open();
    expect(screen.getByRole("button", { name: "추가" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("금액"), { target: { value: "1000" } });
    expect(screen.getByRole("button", { name: "추가" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "  " } });
    expect(screen.getByRole("button", { name: "추가" })).toBeDisabled();
  });

  it("shows an error when saving fails", async () => {
    createMock.mockRejectedValueOnce({ response: { status: 400, data: { detail: "FUTURE_DATE" } } });
    open();
    fireEvent.change(screen.getByLabelText("금액"), { target: { value: "1000" } });
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(await screen.findByText("미래 날짜는 입력할 수 없습니다.")).toBeInTheDocument();
  });

  it("offers my custom categories and submits the chosen one", async () => {
    open();
    await screen.findByRole("option", { name: "반려동물" });
    // 삭제한 기본 카테고리는 고를 수 없다.
    await waitFor(() => expect(screen.queryByRole("option", { name: "쇼핑" })).toBeNull());
    fireEvent.change(screen.getByLabelText("금액"), { target: { value: "30000" } });
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "사료" } });
    fireEvent.change(screen.getByLabelText("카테고리"), { target: { value: "custom:aaaaaaaaaaaa" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ merchant: "사료", category: "custom:aaaaaaaaaaaa" })));
  });

  it("renders nothing while closed and reports the close button", () => {
    const onClose = vi.fn();
    const { rerender } = renderWithClient(<ManualEntryForm open={false} onClose={onClose} />);
    expect(screen.queryByRole("form", { name: "거래 직접 입력" })).not.toBeInTheDocument();
    rerender(<ManualEntryForm open onClose={onClose} />);
    expect(screen.getByRole("form", { name: "거래 직접 입력" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(onClose).toHaveBeenCalled();
  });
});
