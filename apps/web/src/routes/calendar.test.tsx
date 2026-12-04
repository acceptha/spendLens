import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { renderWithClient } from "../test/renderWithClient";

const { fetchMonthsMock, fetchByDayMock, fetchSummaryMock, fetchTransactionsMock } = vi.hoisted(
  () => ({
    fetchMonthsMock: vi.fn(),
    fetchByDayMock: vi.fn(),
    fetchSummaryMock: vi.fn(),
    fetchTransactionsMock: vi.fn(),
  }),
);
vi.mock("../lib/api", () => ({
  fetchCategories: vi.fn().mockResolvedValue([]),
  fetchMonths: fetchMonthsMock,
  fetchByDay: fetchByDayMock,
  fetchSummary: fetchSummaryMock,
  fetchTransactions: fetchTransactionsMock,
  api: { post: vi.fn() },
}));

import { CalendarPage } from "./calendar";

const SUMMARY = {
  month: "2026-09", total_amount: "3953930.00", transaction_count: 40,
  prev_month: "2026-08", prev_month_total: "0", prev_month_diff_pct: null,
  income_total: "3117000.00", net_savings: "-836930.00", savings_rate: null,
};

function renderPage() {
  return renderWithClient(<MemoryRouter><CalendarPage /></MemoryRouter>);
}

describe("CalendarPage", () => {
  beforeEach(() => {
    fetchMonthsMock.mockReset().mockResolvedValue(["2026-09", "2026-08"]);
    fetchByDayMock.mockReset().mockResolvedValue([
      { date: "2026-09-04", expense: "156000.00", income: "117000.00", count: 3 },
    ]);
    fetchSummaryMock.mockReset().mockResolvedValue(SUMMARY);
    fetchTransactionsMock.mockReset().mockResolvedValue([]);
  });

  it("opens on the latest month with data and shows income, expense, and net", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "2026년 9월" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("₩3,117,000")).toBeInTheDocument());
    expect(screen.getByText("₩3,953,930")).toBeInTheDocument();
    expect(screen.getByText("-₩836,930")).toBeInTheDocument();
    expect(fetchByDayMock).toHaveBeenCalledWith("2026-09");
  });

  it("does not request transactions until a day is selected", async () => {
    renderPage();
    await screen.findByRole("button", { name: /9월 4일/ });
    expect(fetchTransactionsMock).not.toHaveBeenCalled();
    expect(screen.getByText("날짜를 누르면 그날 거래가 보입니다.")).toBeInTheDocument();
  });

  it("lists that day's transactions when a day is clicked", async () => {
    fetchTransactionsMock.mockResolvedValue([
      {
        id: "t1", txn_date: "2026-09-04", txn_time: null, amount: "156000.00",
        merchant_raw: "이마트 성수점", category: "grocery", auto_category: "grocery",
        user_category_override: null, effective_category: "grocery",
      },
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /9월 4일/ }));
    expect(await screen.findByText(/이마트 성수점/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "9월 4일 (금)" })).toBeInTheDocument();
    expect(fetchTransactionsMock).toHaveBeenCalledWith({ date: "2026-09-04", limit: 200 });
  });

  it("says so when the selected day has no transactions", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /9월 5일/ }));
    expect(await screen.findByText("이 날은 거래가 없습니다.")).toBeInTheDocument();
  });

  it("moves to the previous month and clears the selected day", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /9월 4일/ }));
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    expect(await screen.findByRole("heading", { name: "2026년 8월" })).toBeInTheDocument();
    await waitFor(() => expect(fetchByDayMock).toHaveBeenCalledWith("2026-08"));
    expect(screen.getByText("날짜를 누르면 그날 거래가 보입니다.")).toBeInTheDocument();
  });

  it("falls back to the current month when there is no data yet", async () => {
    fetchMonthsMock.mockResolvedValue([]);
    fetchByDayMock.mockResolvedValue([]);
    renderPage();
    await waitFor(() => expect(fetchByDayMock).toHaveBeenCalled());
    expect(screen.queryByText("로딩…")).not.toBeInTheDocument();
  });

  it("jumps straight to a month picked from the title", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "2026년 9월" }));
    fireEvent.click(screen.getByRole("button", { name: "2026년 3월" }));
    expect(await screen.findByRole("heading", { name: "2026년 3월" })).toBeInTheDocument();
    await waitFor(() => expect(fetchByDayMock).toHaveBeenCalledWith("2026-03"));
  });
});
