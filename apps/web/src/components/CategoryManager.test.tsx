import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithClient } from "../test/renderWithClient";

const { fetchMock, createMock, renameMock, deleteMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(), createMock: vi.fn(), renameMock: vi.fn(), deleteMock: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  fetchCategories: fetchMock, createCategory: createMock,
  renameCategory: renameMock, deleteCategory: deleteMock, api: {},
}));

import { CategoryManager } from "./CategoryManager";

const PET = { key: "custom:aaaaaaaaaaaa", name: "반려동물" };

async function openManager() {
  renderWithClient(<CategoryManager open onClose={() => {}} />);
}

describe("CategoryManager", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue([PET]);
    createMock.mockReset().mockResolvedValue({ key: "custom:bbbbbbbbbbbb", name: "육아" });
    renameMock.mockReset().mockResolvedValue({ ...PET, name: "강아지" });
    deleteMock.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is collapsed until opened, then lists my categories", async () => {
    const onClose = vi.fn();
    const { rerender } = renderWithClient(<CategoryManager open={false} onClose={onClose} />);
    expect(screen.queryByRole("region", { name: "카테고리 관리" })).not.toBeInTheDocument();
    rerender(<CategoryManager open onClose={onClose} />);
    expect(await screen.findByText("반려동물")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("shows an empty message when nothing was added", async () => {
    fetchMock.mockResolvedValue([]);
    await openManager();
    expect(await screen.findByText("아직 추가한 카테고리가 없습니다.")).toBeInTheDocument();
  });

  it("adds a category with a trimmed name and refetches the list", async () => {
    await openManager();
    await screen.findByText("반려동물");
    const add = screen.getByRole("button", { name: "추가" });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("새 카테고리 이름"), { target: { value: "  육아 " } });
    fetchMock.mockResolvedValue([PET, { key: "custom:bbbbbbbbbbbb", name: "육아" }]);
    fireEvent.click(add);
    await waitFor(() => expect(createMock).toHaveBeenCalledWith("육아"));
    expect(await screen.findByText("육아")).toBeInTheDocument();
    expect(screen.getByLabelText("새 카테고리 이름")).toHaveValue("");
  });

  it("explains a duplicate name", async () => {
    createMock.mockRejectedValue({ response: { status: 409, data: { detail: "DUPLICATE_CATEGORY_NAME" } } });
    await openManager();
    fireEvent.change(screen.getByLabelText("새 카테고리 이름"), { target: { value: "커피" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(await screen.findByText("같은 이름의 카테고리가 이미 있습니다.")).toBeInTheDocument();
  });

  it("explains the limit", async () => {
    createMock.mockRejectedValue({
      response: { status: 400, data: { detail: { error: "CATEGORY_LIMIT_REACHED", limit: 30 } } },
    });
    await openManager();
    fireEvent.change(screen.getByLabelText("새 카테고리 이름"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(await screen.findByText("카테고리는 30개까지 추가할 수 있습니다.")).toBeInTheDocument();
  });

  it("renames a category", async () => {
    await openManager();
    fireEvent.click(await screen.findByRole("button", { name: "반려동물 이름 변경" }));
    const input = screen.getByLabelText("반려동물 새 이름");
    expect(input).toHaveValue("반려동물");
    fireEvent.change(input, { target: { value: "강아지" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(renameMock).toHaveBeenCalledWith(PET.key, "강아지"));
    await waitFor(() => expect(screen.queryByLabelText("반려동물 새 이름")).not.toBeInTheDocument());
  });

  it("deletes only after confirmation that mentions what happens to transactions", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await openManager();
    fireEvent.click(await screen.findByRole("button", { name: "반려동물 삭제" }));
    expect(confirm.mock.calls[0][0]).toMatch(/자동 분류값으로 돌아가고/);
    expect(deleteMock).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "반려동물 삭제" }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith(PET.key));
  });
});
