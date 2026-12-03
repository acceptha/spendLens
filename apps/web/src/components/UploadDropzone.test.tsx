import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PageFileDrop, UploadButton, UploadDropzone, UploadProgress } from "./UploadDropzone";

const file = new File(["x"], "samsung.xlsx");

function drop(el: HTMLElement) {
  fireEvent.drop(el, { dataTransfer: { files: [file] } });
}
const dragData = { dataTransfer: { types: ["Files"], files: [file] } };

describe("UploadButton", () => {
  it("passes the chosen file up", () => {
    const onFile = vi.fn();
    render(<UploadButton onFile={onFile} />);
    expect(screen.getByRole("button", { name: "명세서 업로드" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("명세서 파일"), { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it("is busy and takes no file while an upload is in progress", () => {
    const onFile = vi.fn();
    render(<UploadButton onFile={onFile} uploading />);
    const button = screen.getByRole("button", { name: "업로드 중…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText("명세서 파일")).toBeDisabled();
  });
});

describe("UploadDropzone (empty-state box)", () => {
  it("explains there are no transactions and passes a dropped file up", () => {
    const onFile = vi.fn();
    render(<UploadDropzone onFile={onFile} />);
    expect(screen.getByText("아직 거래가 없습니다.")).toBeInTheDocument();
    drop(screen.getByText(/드래그하거나 클릭/));
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it("ignores new files while an upload is in progress", () => {
    const onFile = vi.fn();
    render(<UploadDropzone onFile={onFile} uploading />);
    drop(screen.getByText(/드래그하거나 클릭/));
    expect(onFile).not.toHaveBeenCalled();
  });
});

describe("UploadProgress", () => {
  it("shows transfer percent while the file is being sent", () => {
    render(<UploadProgress progress={0.42} fileName="samsung.xlsx" />);
    const bar = screen.getByRole("progressbar", { name: "업로드 진행" });
    expect(bar).toHaveAttribute("aria-valuenow", "42");
    expect(screen.getByText("올리는 중 42%")).toBeInTheDocument();
    expect(screen.getByText("samsung.xlsx")).toBeInTheDocument();
  });

  it("switches to an indeterminate bar once the server is processing", () => {
    // 전송 100% 이후(progress=1)와 진행률을 모를 때(null) 모두 "분석 중"
    const { rerender } = render(<UploadProgress progress={1} />);
    expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
    expect(screen.getByText("거래 분석 중…")).toBeInTheDocument();
    rerender(<UploadProgress progress={null} />);
    expect(screen.getByText("거래 분석 중…")).toBeInTheDocument();
  });
});

describe("PageFileDrop", () => {
  it("shows an overlay while a file is dragged over the page and uploads on drop", () => {
    const onFile = vi.fn();
    render(<PageFileDrop onFile={onFile} />);
    expect(screen.queryByTestId("page-drop-overlay")).not.toBeInTheDocument();

    fireEvent.dragEnter(window, dragData);
    expect(screen.getByText("여기에 놓으면 업로드합니다")).toBeInTheDocument();
    fireEvent.drop(window, dragData);
    expect(onFile).toHaveBeenCalledWith(file);
    expect(screen.queryByTestId("page-drop-overlay")).not.toBeInTheDocument();
  });

  it("hides the overlay only when the drag has left the page entirely", () => {
    render(<PageFileDrop onFile={vi.fn()} />);
    fireEvent.dragEnter(window, dragData); // 페이지 진입
    fireEvent.dragEnter(window, dragData); // 자식 요소 진입
    fireEvent.dragLeave(window, dragData); // 자식에서 나옴 — 아직 페이지 안
    expect(screen.getByTestId("page-drop-overlay")).toBeInTheDocument();
    fireEvent.dragLeave(window, dragData);
    expect(screen.queryByTestId("page-drop-overlay")).not.toBeInTheDocument();
  });

  it("ignores drags that are not files (text, links)", () => {
    const onFile = vi.fn();
    render(<PageFileDrop onFile={onFile} />);
    const text = { dataTransfer: { types: ["text/plain"], files: [] } };
    fireEvent.dragEnter(window, text);
    expect(screen.queryByTestId("page-drop-overlay")).not.toBeInTheDocument();
    fireEvent.drop(window, text);
    expect(onFile).not.toHaveBeenCalled();
  });

  it("does not start a second upload while one is in progress", () => {
    const onFile = vi.fn();
    render(<PageFileDrop onFile={onFile} uploading />);
    fireEvent.dragEnter(window, dragData);
    expect(screen.getByText("업로드가 끝난 뒤 다시 올려주세요")).toBeInTheDocument();
    fireEvent.drop(window, dragData);
    expect(onFile).not.toHaveBeenCalled();
  });
});
