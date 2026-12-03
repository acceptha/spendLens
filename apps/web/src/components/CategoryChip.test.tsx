import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";


import { CategoryChip } from "./CategoryChip";

describe("CategoryChip", () => {
  it("displays effective category", () => {
    render(
      <CategoryChip
        effective="coffee"
        isOverridden={false}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /커피/ })).toBeInTheDocument();
  });

  it("shows override dot when overridden", () => {
    render(
      <CategoryChip
        effective="groceries"
        isOverridden={true}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /장보기/ }).textContent).toContain("•");
  });

  it("selecting a category reports it exactly once", () => {
    // 서버 요청은 useCategoryOverride(mutation) 한 곳에서만 — 칩이 직접 보내면 PATCH가 두 번 나간다.
    const onChange = vi.fn();
    render(
      <CategoryChip
        effective="unknown"
        isOverridden={false}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /미분류/ }));
    fireEvent.click(screen.getByRole("button", { name: /장보기/ }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("groceries");
    expect(screen.queryByRole("button", { name: /^\s*쇼핑/ })).toBeNull(); // 드롭다운 닫힘
  });

  it("picking the current category does nothing", () => {
    const onChange = vi.fn();
    render(
      <CategoryChip effective="unknown" isOverridden={false} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /미분류/ }));
    fireEvent.click(screen.getByRole("button", { name: /✓.*미분류/ }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("offers custom categories after the built-in ones and shows their names", () => {
    const onChange = vi.fn();
    const custom = [{ key: "custom:aaaaaaaaaaaa", name: "반려동물" }];
    const { rerender } = render(
      <CategoryChip effective="etc" isOverridden={false} onChange={onChange} custom={custom} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "카테고리: 기타" }));
    fireEvent.click(screen.getByRole("button", { name: /반려동물/ }));
    expect(onChange).toHaveBeenCalledWith("custom:aaaaaaaaaaaa");

    rerender(
      <CategoryChip effective="custom:aaaaaaaaaaaa" isOverridden onChange={onChange} custom={custom} />,
    );
    expect(screen.getByRole("button", { name: "카테고리: 반려동물" })).toBeInTheDocument();
  });

  it("does not show a raw key for a custom category it has no name for", () => {
    render(<CategoryChip effective="custom:cccccccccccc" isOverridden onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "카테고리: 추가 카테고리" })).toBeInTheDocument();
  });

  it("shows each category in its own fixed color, on the chip and in the list", () => {
    const custom = [{ key: "custom:aaaaaaaaaaaa", name: "반려동물" }];
    render(<CategoryChip effective="coffee" isOverridden={false} onChange={() => {}} custom={custom} />);
    const chip = screen.getByRole("button", { name: "카테고리: 커피" });
    expect(chip.querySelector("[data-color]")).toHaveAttribute("data-color", "amber");
    // 칩 자체는 색으로 칠하지 않는다 — 색은 점으로만.
    expect(chip.className).not.toMatch(/bg-(blue|amber)-/);

    fireEvent.click(chip);
    const color = (name: RegExp) =>
      screen.getByRole("button", { name }).querySelector("[data-color]")?.getAttribute("data-color");
    expect(color(/^장보기$/)).toBe("lime");
    expect(color(/^미분류$/)).toBe("zinc");
    expect(color(/^반려동물$/)).toBe("purple");
  });
});
