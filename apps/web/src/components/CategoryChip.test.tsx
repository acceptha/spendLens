import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";


import { CategoryChip } from "./CategoryChip";

describe("CategoryChip", () => {
  it("displays effective category", () => {
    render(
      <CategoryChip
        effective="snack"
        isOverridden={false}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /간식/ })).toBeInTheDocument();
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
      <CategoryChip effective="shopping" isOverridden={false} onChange={onChange} custom={custom} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "카테고리: 쇼핑" }));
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
    render(<CategoryChip effective="snack" isOverridden={false} onChange={() => {}} custom={custom} />);
    const chip = screen.getByRole("button", { name: "카테고리: 간식" });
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

  it("groups the list into variable, fixed and other", () => {
    const custom = [
      { key: "custom:aaaaaaaaaaaa", name: "반려동물" },
      { key: "custom:bbbbbbbbbbbb", name: "헬스장", cost_type: "fixed" as const },
    ];
    render(<CategoryChip effective="snack" isOverridden={false} onChange={() => {}} custom={custom} />);
    fireEvent.click(screen.getByRole("button", { name: "카테고리: 간식" }));
    const labels = (group: string) =>
      within(screen.getByRole("group", { name: group })).getAllByRole("button")
        .map((b) => b.textContent?.replace("✓ ", ""));
    expect(labels("지출 · 변동비")).toEqual([
      "식비", "간식", "장보기", "교통", "의료", "여가", "쇼핑", "보낸 돈", "미분류", "반려동물"]);
    expect(labels("지출 · 고정비")).toEqual(["주거", "통신", "보험", "구독", "저축", "헬스장"]);
    expect(labels("수입")).toEqual(["월급", "용돈", "부수입", "받은 돈"]);
    expect(labels("합계 제외")).toEqual(["카드대금", "내 계좌 이체"]);
  });

  it("has no way to add a category unless the parent supports it", () => {
    render(<CategoryChip effective="snack" isOverridden={false} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "카테고리: 간식" }));
    expect(screen.queryByRole("button", { name: "+ 새 카테고리" })).toBeNull();
  });

  it("creates a new category from the list with a trimmed name and the chosen cost type", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const onChange = vi.fn();
    render(<CategoryChip effective="shopping" isOverridden={false} onChange={onChange} onCreate={onCreate} />);
    fireEvent.click(screen.getByRole("button", { name: "카테고리: 쇼핑" }));
    fireEvent.click(screen.getByRole("button", { name: "+ 새 카테고리" }));
    expect(screen.getByRole("button", { name: "추가" })).toBeDisabled();   // 이름이 비어 있다
    fireEvent.change(screen.getByLabelText("새 카테고리 이름"), { target: { value: "  헬스장 " } });
    fireEvent.change(screen.getByLabelText("새 카테고리 고정비·변동비"), { target: { value: "fixed" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith("헬스장", "fixed"));
    // 지정은 부모가 한다 — 칩은 닫히기만 한다.
    await waitFor(() => expect(screen.queryByLabelText("새 카테고리 이름")).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the form open and explains why when creating fails", async () => {
    const onCreate = vi.fn().mockRejectedValue(
      { response: { status: 409, data: { detail: "DUPLICATE_CATEGORY_NAME" } } });
    render(<CategoryChip effective="shopping" isOverridden={false} onChange={() => {}} onCreate={onCreate} />);
    fireEvent.click(screen.getByRole("button", { name: "카테고리: 쇼핑" }));
    fireEvent.click(screen.getByRole("button", { name: "+ 새 카테고리" }));
    fireEvent.change(screen.getByLabelText("새 카테고리 이름"), { target: { value: "쇼핑" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(await screen.findByText("같은 이름의 카테고리가 이미 있습니다.")).toBeInTheDocument();
    expect(screen.getByLabelText("새 카테고리 이름")).toHaveValue("쇼핑");
  });

  it("leaves out built-in categories the user deleted", () => {
    render(<CategoryChip effective="food" isOverridden={false} onChange={() => {}} hidden={["snack", "telecom"]} />);
    fireEvent.click(screen.getByRole("button", { name: "카테고리: 식비" }));
    expect(screen.queryByRole("button", { name: "간식" })).toBeNull();
    expect(screen.queryByRole("button", { name: "통신" })).toBeNull();
    expect(screen.getByRole("button", { name: "장보기" })).toBeInTheDocument();
  });
});
