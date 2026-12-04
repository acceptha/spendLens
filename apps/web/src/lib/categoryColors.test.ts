import { describe, it, expect } from "vitest";
import { BUILTIN_CATEGORIES } from "./categories";
import { CATEGORY_COLORS, categoryColor, categoryDotClass } from "./categoryColors";

// tailwind.config.js safelist에 있는 색 — 여기 없는 이름을 쓰면 동적 클래스가 빌드에서 빠진다.
const SAFELISTED = [
  "slate", "gray", "zinc", "stone", "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal",
  "cyan", "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose",
];
const CUSTOM = Array.from({ length: 12 }, (_, i) => ({
  key: `custom:${String(i).padStart(12, "0")}`, name: `c${i}`,
}));

describe("category colors", () => {
  it("gives every built-in category its own color", () => {
    expect(Object.keys(CATEGORY_COLORS).sort()).toEqual([...BUILTIN_CATEGORIES].sort());
    const colors = BUILTIN_CATEGORIES.map((c) => categoryColor(c));
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("uses only colors that survive the build", () => {
    const all = [
      ...BUILTIN_CATEGORIES.map((c) => categoryColor(c)),
      ...CUSTOM.map((c) => categoryColor(c.key, CUSTOM)),
      categoryColor("nope"),
    ];
    for (const color of all) expect(SAFELISTED).toContain(color);
  });

  it("keeps a category's color the same regardless of what else is shown", () => {
    expect(categoryColor("snack")).toBe(categoryColor("snack", CUSTOM));
    expect(categoryDotClass("snack")).toBe("bg-amber-500");
  });

  it("assigns custom categories by the order they were added, starting with an unused color", () => {
    expect(categoryColor(CUSTOM[0].key, CUSTOM)).toBe("purple");
    expect(Object.values(CATEGORY_COLORS)).not.toContain("purple");
    expect(categoryColor(CUSTOM[1].key, CUSTOM)).not.toBe(categoryColor(CUSTOM[0].key, CUSTOM));
    // 색이 모자라면 처음부터 다시 돈다.
    expect(categoryColor(CUSTOM[10].key, CUSTOM)).toBe(categoryColor(CUSTOM[0].key, CUSTOM));
  });

  it("falls back to gray for an unknown or not-yet-loaded category", () => {
    expect(categoryColor("nope")).toBe("zinc");
    expect(categoryColor("custom:ffffffffffff", CUSTOM)).toBe("zinc");
    expect(categoryColor(CUSTOM[0].key)).toBe("zinc");
  });
});
