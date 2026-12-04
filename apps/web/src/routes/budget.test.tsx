import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { renderWithClient } from "../test/renderWithClient";
import type { BudgetStatus } from "../lib/api";

const { fetchMonthsMock, fetchBudgetStatusMock, putBudgetMock, fetchCategoriesMock } = vi.hoisted(() => ({
  fetchMonthsMock: vi.fn(), fetchBudgetStatusMock: vi.fn(), putBudgetMock: vi.fn(),
  fetchCategoriesMock: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  fetchMonths: fetchMonthsMock,
  fetchBudgetStatus: fetchBudgetStatusMock,
  putBudget: putBudgetMock,
  fetchCategories: fetchCategoriesMock,
  fetchBuiltinCategories: vi.fn().mockResolvedValue([]),
  api: { post: vi.fn() },
}));
vi.mock("../lib/month", () => ({ currentMonthKST: () => "2026-10" }));

import { BudgetPage } from "./budget";

const status = (o: Partial<BudgetStatus>): BudgetStatus => ({
  month: "2026-10", is_current: true, days_elapsed: 20, days_in_month: 31, items: [], ...o,
});
const coffee = {
  category: "snack", budget: "50000", spent: "62000", ratio: 1.24,
  projected: "96100", level: "over" as const,
};

function setup(path = "/budget") {
  return renderWithClient(<MemoryRouter initialEntries={[path]}><BudgetPage /></MemoryRouter>);
}

describe("BudgetPage", () => {
  beforeEach(() => {
    fetchMonthsMock.mockReset().mockResolvedValue(["2026-09"]);
    fetchBudgetStatusMock.mockReset();
    putBudgetMock.mockReset().mockResolvedValue(undefined);
    fetchCategoriesMock.mockReset().mockResolvedValue([]);
  });

  it("empty current month asks for a total budget first", async () => {
    fetchBudgetStatusMock.mockResolvedValue(status({}));
    setup();
    expect(await screen.findByText(/총 지출 한도부터 정해보세요/)).toBeInTheDocument();
    expect(screen.getByText(/이전 달 기록에도 적용/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("총 지출 예산"), { target: { value: "1500000" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(putBudgetMock).toHaveBeenCalledWith("_total", 1500000));
  });

  it("edits a category budget and clears it with an empty value", async () => {
    fetchBudgetStatusMock.mockResolvedValue(status({ items: [coffee] }));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "편집: 간식" }));
    const input = screen.getByLabelText("간식 예산");
    fireEvent.change(input, { target: { value: "70000" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(putBudgetMock).toHaveBeenCalledWith("snack", 70000));

    fireEvent.click(await screen.findByRole("button", { name: "편집: 간식" }));
    fireEvent.change(screen.getByLabelText("간식 예산"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(putBudgetMock).toHaveBeenLastCalledWith("snack", null));
  });

  it("adds a budget for a category without one", async () => {
    fetchBudgetStatusMock.mockResolvedValue(status({ items: [coffee] }));
    setup();
    await screen.findByText("간식");
    fireEvent.change(screen.getByLabelText("예산 추가 카테고리"), { target: { value: "shopping" } });
    fireEvent.change(screen.getByLabelText("예산 추가 금액"), { target: { value: "300000" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() => expect(putBudgetMock).toHaveBeenCalledWith("shopping", 300000));
  });

  it("past month is read-only with a notice", async () => {
    fetchBudgetStatusMock.mockResolvedValue(
      status({ month: "2026-09", is_current: false, days_elapsed: 30, days_in_month: 30,
               items: [{ ...coffee, projected: null }] }));
    setup("/budget?month=2026-09");
    expect(await screen.findByText(/예산 변경은 이번 달부터 적용됩니다/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /편집/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "추가" })).toBeNull();
    expect(fetchBudgetStatusMock).toHaveBeenCalledWith("2026-09");
  });

  it("shows and adds budgets for my custom categories by name", async () => {
    fetchCategoriesMock.mockResolvedValue([
      { key: "custom:aaaaaaaaaaaa", name: "반려동물" },
      { key: "custom:bbbbbbbbbbbb", name: "육아" },
    ]);
    fetchBudgetStatusMock.mockResolvedValue(status({
      items: [{ ...coffee, category: "custom:aaaaaaaaaaaa" }],
    }));
    setup();
    expect(await screen.findByText("반려동물")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "편집: 반려동물" })).toBeInTheDocument();
    // 이미 예산이 있는 추가 카테고리는 빠지고, 없는 것만 고를 수 있다.
    const select = screen.getByLabelText("예산 추가 카테고리");
    expect(within(select).getByRole("option", { name: "육아" })).toBeInTheDocument();
    expect(within(select).queryByRole("option", { name: "반려동물" })).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: "custom:bbbbbbbbbbbb" } });
    fireEvent.change(screen.getByLabelText("예산 추가 금액"), { target: { value: "200000" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() => expect(putBudgetMock).toHaveBeenCalledWith("custom:bbbbbbbbbbbb", 200000));
  });
});
