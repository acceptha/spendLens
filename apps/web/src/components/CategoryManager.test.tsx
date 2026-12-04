import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { renderWithClient } from "../test/renderWithClient";

const { fetchMock, builtinMock, createMock, updateMock, deleteMock, restoreMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(), builtinMock: vi.fn(), createMock: vi.fn(), updateMock: vi.fn(),
  deleteMock: vi.fn(), restoreMock: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  fetchCategories: fetchMock, fetchBuiltinCategories: builtinMock, createCategory: createMock,
  updateCategory: updateMock, deleteCategory: deleteMock, restoreCategory: restoreMock, api: {},
}));

import { CategoryManager } from "./CategoryManager";
import { BUILTIN_CATEGORIES } from "../lib/categories";

const PET = { key: "custom:aaaaaaaaaaaa", name: "반려동물", cost_type: "variable", count: 12 };
const GYM = { key: "custom:bbbbbbbbbbbb", name: "헬스장", cost_type: "fixed", count: 0 };
const PROTECTED = ["unknown", "received", "card_payment", "own_transfer"];

function builtin(over: Record<string, { hidden?: boolean; count?: number }> = {}) {
  return BUILTIN_CATEGORIES.map((key) => ({
    key, hidden: false, deletable: !PROTECTED.includes(key), count: 0, ...over[key],
  }));
}

function openManager() {
  return renderWithClient(<CategoryManager open onClose={() => {}} />);
}

function names(section: string) {
  return within(screen.getByRole("region", { name: section })).getAllByRole("listitem")
    .map((li) => li.textContent);
}

describe("CategoryManager", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue([PET, GYM]);
    builtinMock.mockReset().mockResolvedValue(builtin({ snack: { count: 56 } }));
    createMock.mockReset().mockResolvedValue({ key: "custom:cccccccccccc", name: "육아", cost_type: "variable" });
    updateMock.mockReset().mockResolvedValue({ ...PET, name: "강아지" });
    deleteMock.mockReset().mockResolvedValue(undefined);
    restoreMock.mockReset().mockResolvedValue(undefined);
  });

  it("is closed until opened, and closes with the button or Escape", async () => {
    const onClose = vi.fn();
    const { rerender } = renderWithClient(<CategoryManager open={false} onClose={onClose} />);
    expect(screen.queryByRole("dialog", { name: "카테고리 관리" })).not.toBeInTheDocument();
    rerender(<CategoryManager open onClose={onClose} />);
    expect(await screen.findByRole("dialog", { name: "카테고리 관리" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("shows built-in and added categories in a variable and a fixed column", async () => {
    openManager();
    await screen.findByText("반려동물");
    await screen.findByText("56건");
    expect(names("변동비").map((t) => t?.replace(/\d+건.*|이름.*|삭제$/g, ""))).toEqual([
      "식비", "간식", "장보기", "교통", "의료", "여가", "쇼핑", "보낸 돈", "미분류", "반려동물"]);
    expect(names("고정비").map((t) => t?.replace(/\d+건.*|이름.*|삭제$/g, ""))).toEqual([
      "주거", "통신", "보험", "구독", "저축", "헬스장"]);
    expect(names("수입").map((t) => t?.replace(/삭제$/, ""))).toEqual(["월급", "용돈", "부수입", "받은 돈"]);
    expect(names("합계 제외")).toEqual(["카드대금", "내 계좌 이체"]);
    expect(screen.getByText("12건")).toBeInTheDocument();
  });

  it("adds a category to the column it was typed in", async () => {
    openManager();
    await screen.findByText("반려동물");
    const add = screen.getByRole("button", { name: "고정비 카테고리 추가" });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("새 고정비 카테고리 이름"), { target: { value: "  관리비 " } });
    fireEvent.click(add);
    await waitFor(() => expect(createMock).toHaveBeenCalledWith("관리비", "fixed"));
    await waitFor(() => expect(screen.getByLabelText("새 고정비 카테고리 이름")).toHaveValue(""));

    fireEvent.change(screen.getByLabelText("새 변동비 카테고리 이름"), { target: { value: "육아" } });
    fireEvent.click(screen.getByRole("button", { name: "변동비 카테고리 추가" }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith("육아", "variable"));
  });

  it("explains a duplicate name and the limit", async () => {
    createMock.mockRejectedValueOnce({ response: { status: 409, data: { detail: "DUPLICATE_CATEGORY_NAME" } } });
    openManager();
    fireEvent.change(screen.getByLabelText("새 변동비 카테고리 이름"), { target: { value: "간식" } });
    fireEvent.click(screen.getByRole("button", { name: "변동비 카테고리 추가" }));
    expect(await screen.findByText("같은 이름의 카테고리가 이미 있습니다.")).toBeInTheDocument();

    createMock.mockRejectedValueOnce({
      response: { status: 400, data: { detail: { error: "CATEGORY_LIMIT_REACHED", limit: 30 } } },
    });
    fireEvent.click(screen.getByRole("button", { name: "변동비 카테고리 추가" }));
    expect(await screen.findByText("카테고리는 30개까지 추가할 수 있습니다.")).toBeInTheDocument();
  });

  it("renames an added category in place", async () => {
    openManager();
    fireEvent.click(await screen.findByRole("button", { name: "반려동물 이름 변경" }));
    const input = screen.getByLabelText("반려동물 새 이름");
    expect(input).toHaveValue("반려동물");
    fireEvent.change(input, { target: { value: "강아지" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(PET.key, { name: "강아지" }));
    await waitFor(() => expect(screen.queryByLabelText("반려동물 새 이름")).not.toBeInTheDocument());
  });

  it("moves an added category to the other column", async () => {
    openManager();
    fireEvent.click(await screen.findByRole("button", { name: "반려동물 고정비로 옮기기" }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(PET.key, { cost_type: "fixed" }));
    fireEvent.click(screen.getByRole("button", { name: "헬스장 변동비로 옮기기" }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(GYM.key, { cost_type: "variable" }));
  });

  it("deletes an added category only after confirming in place", async () => {
    openManager();
    fireEvent.click(await screen.findByRole("button", { name: "반려동물 삭제" }));
    expect(screen.getByText(/거래 12건은 자동 분류값으로 돌아가고/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(deleteMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "반려동물 삭제" }));
    fireEvent.click(screen.getByRole("button", { name: "반려동물 삭제 확인" }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith(PET.key));
  });

  it("deletes a built-in category after saying its transactions become unclassified", async () => {
    openManager();
    fireEvent.click(await screen.findByRole("button", { name: "간식 삭제" }));
    expect(screen.getByText(/거래 56건은 미분류로 바뀌고/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "간식 삭제 확인" }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith("snack"));
  });

  it("offers no rename for built-ins and no delete for protected ones", async () => {
    openManager();
    await screen.findByRole("button", { name: "간식 삭제" });
    expect(screen.queryByRole("button", { name: "간식 이름 변경" })).toBeNull();
    for (const name of ["미분류", "받은 돈", "카드대금", "내 계좌 이체"]) {
      expect(screen.queryByRole("button", { name: `${name} 삭제` })).toBeNull();
    }
  });

  it("lists deleted built-ins separately and restores them", async () => {
    builtinMock.mockResolvedValue(builtin({ snack: { hidden: true } }));
    openManager();
    const section = await screen.findByRole("region", { name: "삭제한 기본 카테고리" });
    expect(within(section).getByText("간식")).toBeInTheDocument();
    expect(names("변동비").some((t) => t?.startsWith("간식"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "간식 되살리기" }));
    await waitFor(() => expect(restoreMock).toHaveBeenCalledWith("snack"));
  });
});
