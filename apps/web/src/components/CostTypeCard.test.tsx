import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { CostTypeBucket } from "../lib/api";
import { CostTypeCard } from "./CostTypeCard";

const DATA: CostTypeBucket[] = [
  {
    cost_type: "fixed", amount: "600000", count: 2,
    categories: [
      { category: "housing", amount: "545000", count: 1 },
      { category: "telecom", amount: "55000", count: 1 },
    ],
  },
  {
    cost_type: "variable", amount: "400000", count: 3,
    categories: [
      { category: "food", amount: "370000", count: 2 },
      { category: "custom:aaaaaaaaaaaa", amount: "30000", count: 1 },
    ],
  },
];

function setup(data: CostTypeBucket[] = DATA) {
  render(
    <MemoryRouter>
      <CostTypeCard data={data} names={{ "custom:aaaaaaaaaaaa": "반려동물" }} />
    </MemoryRouter>,
  );
}

describe("CostTypeCard", () => {
  it("shows fixed and variable totals with their share of spending", () => {
    setup();
    const fixed = within(screen.getByRole("region", { name: "고정비" }));
    expect(fixed.getByText("₩600,000")).toBeInTheDocument();
    expect(fixed.getByText("60%")).toBeInTheDocument();
    const variable = within(screen.getByRole("region", { name: "변동비" }));
    expect(variable.getByText("₩400,000")).toBeInTheDocument();
    expect(variable.getByText("40%")).toBeInTheDocument();
  });

  it("lists each group's categories as links to their transactions", () => {
    setup();
    const fixed = within(screen.getByRole("region", { name: "고정비" }));
    expect(fixed.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/app?category=housing", "/app?category=telecom",
    ]);
    expect(fixed.getByText("주거")).toBeInTheDocument();
    const variable = within(screen.getByRole("region", { name: "변동비" }));
    expect(variable.getByText("식비")).toBeInTheDocument();
    expect(variable.getByRole("link", { name: /반려동물/ }))
      .toHaveAttribute("href", "/app?category=custom%3Aaaaaaaaaaaaa");
  });

  it("says so when a group has no spending", () => {
    setup([
      { cost_type: "fixed", amount: "0", count: 0, categories: [] },
      DATA[1],
    ]);
    const fixed = within(screen.getByRole("region", { name: "고정비" }));
    expect(fixed.getByText("데이터 없음")).toBeInTheDocument();
    expect(fixed.getByText("0%")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "변동비" })).getByText("100%")).toBeInTheDocument();
  });
});
