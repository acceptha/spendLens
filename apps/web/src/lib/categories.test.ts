import { describe, it, expect } from "vitest";
import { CATEGORIES } from "../components/CategoryChip";
import {
  CATEGORY_LABELS, allCategories, budgetLabel, budgetableCategories, categoryKey, categoryLabel,
  categoryNames,
} from "./categories";

const CUSTOM = [
  { key: "custom:aaaaaaaaaaaa", name: "반려동물" },
  { key: "custom:bbbbbbbbbbbb", name: "육아" },
];

describe("category labels", () => {
  it("covers every category key", () => {
    expect(Object.keys(CATEGORY_LABELS).sort()).toEqual([...CATEGORIES].sort());
  });

  it("round-trips label ↔ key and falls back to input", () => {
    expect(categoryLabel("snack")).toBe("간식");
    expect(categoryKey("간식")).toBe("snack");
    expect(categoryLabel("nope")).toBe("nope");
    expect(categoryKey("nope")).toBe("nope");
  });
});

describe("custom categories", () => {
  const names = categoryNames(CUSTOM);

  it("labels a custom category by its name, both ways", () => {
    expect(categoryLabel("custom:aaaaaaaaaaaa", names)).toBe("반려동물");
    expect(categoryKey("반려동물", names)).toBe("custom:aaaaaaaaaaaa");
    expect(budgetLabel("custom:bbbbbbbbbbbb", names)).toBe("육아");
    expect(budgetLabel("_total", names)).toBe("총 지출");
  });

  it("never shows a raw custom key when the name is unknown", () => {
    expect(categoryLabel("custom:cccccccccccc")).toBe("추가 카테고리");
    expect(categoryLabel("custom:cccccccccccc", names)).toBe("추가 카테고리");
  });

  it("lists custom categories after the built-in ones", () => {
    expect(allCategories(CUSTOM).slice(-2)).toEqual(CUSTOM.map((c) => c.key));
    expect(allCategories()).toEqual([...CATEGORIES]);
  });

  it("lets custom categories take a budget, unlike income/transfer/savings", () => {
    const keys = budgetableCategories(CUSTOM);
    expect(keys).toEqual(expect.arrayContaining(["snack", ...CUSTOM.map((c) => c.key)]));
    for (const k of ["salary", "received", "card_payment", "own_transfer"]) expect(keys).not.toContain(k);
    expect(keys).toContain("savings");   // 저축은 고정비 지출
    expect(keys).toContain("sent");
  });
});
