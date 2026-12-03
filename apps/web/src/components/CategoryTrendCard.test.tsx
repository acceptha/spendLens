import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, within } from "@testing-library/react";
import { renderWithClient } from "../test/renderWithClient";

const { fetchMock, categoriesMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(), categoriesMock: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  fetchCategoryTrend: fetchMock, fetchCategories: categoriesMock, api: {},
}));

import { CategoryTrendCard } from "./CategoryTrendCard";

// jsdom에는 ResizeObserver가 없다 — 차트(recharts ResponsiveContainer)가 마운트될 때 필요.
vi.stubGlobal("ResizeObserver", class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

const TREND = {
  months: ["2026-09", "2026-10"],
  categories: [
    { category: "groceries", amounts: ["300000.00", "250000.00"], total: "550000.00" },
    { category: "dinner", amounts: ["100000.00", "120000.00"], total: "220000.00" },
    { category: "coffee", amounts: ["40000.00", "0"], total: "40000.00" },
    { category: "shopping", amounts: ["0", "30000.00"], total: "30000.00" },
  ],
};

function rowLabels() {
  const table = screen.getByRole("table", { name: "카테고리별 월 지출" });
  return within(table).getAllByRole("rowheader").map((h) => h.textContent);
}

describe("CategoryTrendCard", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(TREND);
    categoriesMock.mockReset().mockResolvedValue([]);
  });

  it("shows the top three categories by default with monthly amounts and totals", async () => {
    renderWithClient(<CategoryTrendCard />);
    await screen.findByRole("table", { name: "카테고리별 월 지출" });
    expect(rowLabels()).toEqual(["장보기", "저녁", "커피"]);
    expect(screen.getByRole("columnheader", { name: "2026-09" })).toBeInTheDocument();
    expect(screen.getByText("₩300,000")).toBeInTheDocument();
    expect(screen.getByText("₩550,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /장보기/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /쇼핑/ })).toHaveAttribute("aria-pressed", "false");
    expect(fetchMock).toHaveBeenCalledWith(6);
  });

  it("adds and removes a category when its button is toggled", async () => {
    renderWithClient(<CategoryTrendCard />);
    await screen.findByRole("table", { name: "카테고리별 월 지출" });
    fireEvent.click(screen.getByRole("button", { name: /쇼핑/ }));
    expect(rowLabels()).toEqual(["장보기", "저녁", "커피", "쇼핑"]);
    fireEvent.click(screen.getByRole("button", { name: /장보기/ }));
    expect(rowLabels()).toEqual(["저녁", "커피", "쇼핑"]);
  });

  it("asks to pick a category when none is selected", async () => {
    renderWithClient(<CategoryTrendCard />);
    await screen.findByRole("table", { name: "카테고리별 월 지출" });
    for (const name of [/장보기/, /저녁/, /커피/]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(screen.getByText("카테고리를 하나 이상 고르세요.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows an empty state without data", async () => {
    fetchMock.mockResolvedValue({ months: [], categories: [] });
    renderWithClient(<CategoryTrendCard />);
    expect(await screen.findByText("데이터 없음")).toBeInTheDocument();
  });

  it("shows an error message when loading fails", async () => {
    fetchMock.mockRejectedValue(new Error("boom"));
    renderWithClient(<CategoryTrendCard />);
    expect(await screen.findByText("추이를 불러오지 못했습니다.")).toBeInTheDocument();
  });

  it("labels a custom category by the name the user gave it", async () => {
    categoriesMock.mockResolvedValue([{ key: "custom:aaaaaaaaaaaa", name: "반려동물" }]);
    fetchMock.mockResolvedValue({
      months: ["2026-10"],
      categories: [{ category: "custom:aaaaaaaaaaaa", amounts: ["90000.00"], total: "90000.00" }],
    });
    renderWithClient(<CategoryTrendCard />);
    expect(await screen.findByRole("button", { name: /반려동물/ })).toBeInTheDocument();
    expect(rowLabels()).toEqual(["반려동물"]);
  });

  it("colors each category button with the category's fixed color, not its rank", async () => {
    renderWithClient(<CategoryTrendCard />);
    const coffee = await screen.findByRole("button", { name: /커피/ });
    expect(coffee.querySelector("[data-color]")).toHaveAttribute("data-color", "amber");
    expect(screen.getByRole("button", { name: /장보기/ }).querySelector("[data-color]"))
      .toHaveAttribute("data-color", "lime");
  });
});
