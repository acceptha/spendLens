import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithClient } from "../test/renderWithClient";

const { fetchMock, putMock } = vi.hoisted(() => ({ fetchMock: vi.fn(), putMock: vi.fn() }));
vi.mock("../lib/api", () => ({
  fetchByPaymentMethod: fetchMock, putPaymentMethodName: putMock, api: {},
}));

import { PaymentMethodCard } from "./PaymentMethodCard";

describe("PaymentMethodCard", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue([
      { method: "card:woori:6247", name: "생활비 카드", amount: "300000.00", count: 20 },
      { method: "card:woori:5102", name: null, amount: "60000.00", count: 4 },
      { method: "cash", name: null, amount: "40000.00", count: 2 },
    ]);
    putMock.mockReset().mockResolvedValue(undefined);
  });

  it("lists spending per payment method with share and count", async () => {
    renderWithClient(<PaymentMethodCard month="2026-10" />);
    expect(await screen.findByText("생활비 카드")).toBeInTheDocument();
    expect(screen.getByText("우리카드 6247")).toBeInTheDocument(); // 이름 옆에 원래 표기
    expect(screen.getByText("우리카드 5102")).toBeInTheDocument();
    expect(screen.getByText("현금")).toBeInTheDocument();
    expect(screen.getByText("₩300,000")).toBeInTheDocument();
    expect(screen.getByText("75% · 20건")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("2026-10");
  });

  it("lets cards be named, but not cash", async () => {
    renderWithClient(<PaymentMethodCard month="2026-10" />);
    await screen.findByText("현금");
    expect(screen.getByRole("button", { name: "우리카드 5102 이름 바꾸기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "현금 이름 바꾸기" })).not.toBeInTheDocument();
  });

  it("saves a new card name", async () => {
    renderWithClient(<PaymentMethodCard month="2026-10" />);
    fireEvent.click(await screen.findByRole("button", { name: "우리카드 5102 이름 바꾸기" }));
    fireEvent.change(screen.getByLabelText("우리카드 5102 이름"), { target: { value: " 체크카드 " } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(putMock).toHaveBeenCalledWith("card:woori:5102", "체크카드"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument());
  });

  it("clears the name when saved empty", async () => {
    renderWithClient(<PaymentMethodCard month="2026-10" />);
    fireEvent.click(await screen.findByRole("button", { name: "생활비 카드 이름 바꾸기" }));
    fireEvent.change(screen.getByLabelText("우리카드 6247 이름"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(putMock).toHaveBeenCalledWith("card:woori:6247", null));
  });

  it("shows an empty state", async () => {
    fetchMock.mockResolvedValue([]);
    renderWithClient(<PaymentMethodCard month="2026-10" />);
    expect(await screen.findByText("데이터 없음")).toBeInTheDocument();
  });
});
