import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { renderWithClient } from "../test/renderWithClient";
import { useAuth } from "../stores/auth";

const { fetchTransactionsMock, fetchPaymentMethodsMock, patchPaymentMethodMock } = vi.hoisted(
  () => ({
    fetchTransactionsMock: vi.fn(),
    fetchPaymentMethodsMock: vi.fn(),
    patchPaymentMethodMock: vi.fn(),
  }),
);
vi.mock("../lib/api", () => ({
  fetchCategories: vi.fn().mockResolvedValue([]),
  fetchConnections: vi.fn().mockResolvedValue({ enabled: false, connections: [] }),
  fetchBuiltinCategories: vi.fn().mockResolvedValue([]),
  fetchTransactions: fetchTransactionsMock,
  fetchMonths: vi.fn(() => Promise.resolve([])),
  fetchPaymentMethods: fetchPaymentMethodsMock,
  patchPaymentMethod: patchPaymentMethodMock,
  patchCategory: vi.fn(), applyCategoryToMerchant: vi.fn(),
  createTransaction: vi.fn(), deleteTransaction: vi.fn(), api: { post: vi.fn() },
}));

import { AppPage } from "./app";

const ROW = {
  id: "t1", txn_date: "2026-10-01", txn_time: null, amount: "4500",
  merchant_raw: "스타벅스 강남점", category: "snack", auto_category: "snack",
  user_category_override: null, effective_category: "snack",
  card_last4: "6247", payment_method: "card:woori:6247", payment_method_override: null,
};

function renderPage() {
  return renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
}

describe("AppPage — 결제수단", () => {
  beforeEach(() => {
    fetchTransactionsMock.mockReset().mockResolvedValue([ROW]);
    fetchPaymentMethodsMock.mockReset().mockResolvedValue([
      { method: "card:woori:6247", name: "생활비 카드", count: 12 },
      { method: "card:woori:5102", name: null, count: 3 },
      { method: "unknown", name: null, count: 1 },
    ]);
    patchPaymentMethodMock.mockReset().mockResolvedValue(undefined);
    useAuth.getState().setAccess("test-token");
  });

  it("shows the payment method of each transaction under the name given to the card", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: "결제수단: 생활비 카드" })).toBeInTheDocument();
  });

  it("changes the payment method of a transaction to cash", async () => {
    // 저장되면 서버도 바뀐 값을 돌려준다(저장 후 목록을 다시 조회한다).
    patchPaymentMethodMock.mockImplementation(async () => {
      fetchTransactionsMock.mockResolvedValue([
        { ...ROW, payment_method: "cash", payment_method_override: "cash" },
      ]);
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "결제수단: 생활비 카드" }));
    fireEvent.click(screen.getByRole("button", { name: /현금$/ }));
    await waitFor(() => expect(patchPaymentMethodMock).toHaveBeenCalledWith("t1", "cash"));
    expect(await screen.findByRole("button", { name: "결제수단: 현금" })).toBeInTheDocument();
  });

  it("filters the list by payment method", async () => {
    renderPage();
    const select = await screen.findByLabelText("결제수단 선택");
    await screen.findByRole("option", { name: "우리카드 5102" });
    fireEvent.change(select, { target: { value: "card:woori:5102" } });
    await waitFor(() =>
      expect(fetchTransactionsMock).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: "card:woori:5102" }),
      ));
  });
});
