import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn().mockResolvedValue(["2026-05", "2026-04"]),
}));
vi.mock("../lib/api", () => ({ fetchMonths: fetchMock }));

import { FilterBar } from "./FilterBar";

describe("FilterBar", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(["2026-05", "2026-04"]);
  });

  it("renders month options from fetchMonths", async () => {
    render(
      <FilterBar
        month={null}
        setMonth={() => {}}
        categories={[]}
        setCategories={() => {}}
        search=""
        setSearch={() => {}}
      />,
    );
    await screen.findByText("2026-05");
    expect(screen.getByText("2026-04")).toBeInTheDocument();
  });

  it("calls setMonth on selection", async () => {
    const setMonth = vi.fn();
    render(
      <FilterBar
        month={null}
        setMonth={setMonth}
        categories={[]}
        setCategories={() => {}}
        search=""
        setSearch={() => {}}
      />,
    );
    await screen.findByText("2026-05");
    fireEvent.change(screen.getByLabelText("월 선택"), { target: { value: "2026-05" } });
    expect(setMonth).toHaveBeenCalledWith("2026-05");
  });

  it("calls setSearch on input", () => {
    const setSearch = vi.fn();
    render(
      <FilterBar
        month={null}
        setMonth={() => {}}
        categories={[]}
        setCategories={() => {}}
        search=""
        setSearch={setSearch}
      />,
    );
    fireEvent.change(screen.getByLabelText("검색"), { target: { value: "스타벅스" } });
    expect(setSearch).toHaveBeenCalledWith("스타벅스");
  });

  it("toggles categories", () => {
    const setCategories = vi.fn();
    render(
      <FilterBar
        month={null}
        setMonth={() => {}}
        categories={["snack"]}
        setCategories={setCategories}
        search=""
        setSearch={() => {}}
      />,
    );
    fireEvent.click(screen.getByLabelText("카테고리 1개 선택됨"));
    const checkbox = screen.getByLabelText("식비");
    fireEvent.click(checkbox);
    expect(setCategories).toHaveBeenCalledWith(["snack", "food"]);
  });

  it("lists custom categories in the category filter", () => {
    const setCategories = vi.fn();
    render(
      <FilterBar
        month={null}
        setMonth={() => {}}
        categories={[]}
        setCategories={setCategories}
        search=""
        setSearch={() => {}}
        customCategories={[{ key: "custom:aaaaaaaaaaaa", name: "반려동물" }]}
      />,
    );
    fireEvent.click(screen.getByLabelText("카테고리 선택"));
    fireEvent.click(screen.getByLabelText("반려동물"));
    expect(setCategories).toHaveBeenCalledWith(["custom:aaaaaaaaaaaa"]);
  });

  function setup(over: Partial<Parameters<typeof FilterBar>[0]> = {}) {
    const props = {
      month: null, setMonth: vi.fn(), categories: [] as string[], setCategories: vi.fn(),
      search: "", setSearch: vi.fn(), paymentMethod: null, setPaymentMethod: vi.fn(),
      paymentOptions: [{ value: "cash", label: "현금" }], ...over,
    };
    render(<FilterBar {...props} />);
    return props;
  }

  it("shows the clear-search button only while there is a search term", () => {
    setup();
    expect(screen.queryByRole("button", { name: "검색어 지우기" })).not.toBeInTheDocument();
  });

  it("clears the search term with the ✕ button", () => {
    const props = setup({ search: "스타벅스" });
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(props.setSearch).toHaveBeenCalledWith("");
  });

  it("shows each selected category as a chip that removes just that one", () => {
    const props = setup({
      categories: ["snack", "custom:aaaaaaaaaaaa"],
      customCategories: [{ key: "custom:aaaaaaaaaaaa", name: "반려동물" }],
    });
    expect(screen.getByRole("button", { name: "반려동물 필터 빼기" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "간식 필터 빼기" }));
    expect(props.setCategories).toHaveBeenCalledWith(["custom:aaaaaaaaaaaa"]);
  });

  it("offers 전체 초기화 only when a filter is set, and it resets every filter", () => {
    const { unmount } = render(
      <FilterBar month={null} setMonth={() => {}} categories={[]} setCategories={() => {}}
        search="" setSearch={() => {}} />,
    );
    expect(screen.queryByRole("button", { name: "전체 초기화" })).not.toBeInTheDocument();
    unmount();

    const props = setup({ month: "2026-05", categories: ["snack"], search: "a", paymentMethod: "cash" });
    fireEvent.click(screen.getByRole("button", { name: "전체 초기화" }));
    expect(props.setMonth).toHaveBeenCalledWith(null);
    expect(props.setPaymentMethod).toHaveBeenCalledWith(null);
    expect(props.setCategories).toHaveBeenCalledWith([]);
    expect(props.setSearch).toHaveBeenCalledWith("");
  });

  it("shows 전체 초기화 for a month-only filter too", () => {
    setup({ month: "2026-05" });
    expect(screen.getByRole("button", { name: "전체 초기화" })).toBeInTheDocument();
  });

  it("offers category management under the category list only when a handler is given", () => {
    const onManageCategories = vi.fn();
    const { unmount } = render(
      <FilterBar month={null} setMonth={() => {}} categories={[]} setCategories={() => {}}
        search="" setSearch={() => {}} />,
    );
    expect(screen.queryByRole("button", { name: "+ 카테고리 추가·관리" })).not.toBeInTheDocument();
    unmount();

    setup({ onManageCategories });
    fireEvent.click(screen.getByLabelText("카테고리 선택"));
    fireEvent.click(screen.getByRole("button", { name: "+ 카테고리 추가·관리" }));
    expect(onManageCategories).toHaveBeenCalledTimes(1);
  });

  it("marks selected category chips with the category's color", () => {
    setup({ categories: ["snack", "groceries"] });
    const color = (name: string) =>
      screen.getByRole("button", { name }).querySelector("[data-color]")?.getAttribute("data-color");
    expect(color("간식 필터 빼기")).toBe("amber");
    expect(color("장보기 필터 빼기")).toBe("lime");
  });

  it("groups the category list into variable, fixed and other", () => {
    render(
      <FilterBar
        month={null} setMonth={() => {}} categories={[]} setCategories={() => {}}
        search="" setSearch={() => {}}
        customCategories={[{ key: "custom:bbbbbbbbbbbb", name: "헬스장", cost_type: "fixed" }]}
      />,
    );
    const labels = (group: string) =>
      Array.from(screen.getByRole("group", { name: group }).querySelectorAll("label"))
        .map((l) => l.textContent);
    expect(labels("지출 · 고정비")).toEqual(["주거", "통신", "보험", "구독", "저축", "헬스장"]);
    expect(labels("지출 · 변동비")).toContain("식비");
    expect(labels("수입")).toEqual(["월급", "용돈", "부수입", "받은 돈"]);
    expect(labels("합계 제외")).toEqual(["카드대금", "내 계좌 이체"]);
  });
});
