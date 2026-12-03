import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { UploadDropzone, UploadProgress, UploadTarget } from "./UploadDropzone";

const file = new File(["x"], "samsung.xlsx");

function drop(el: HTMLElement) {
  fireEvent.drop(el, { dataTransfer: { files: [file] } });
}
const dragData = { dataTransfer: { types: ["Files"], files: [file] } };

describe("UploadTarget", () => {
  it("looks like a drop target and says files can be dragged onto it", () => {
    render(<UploadTarget onFile={vi.fn()} />);
    const target = screen.getByRole("button", { name: "명세서 업로드" });
    expect(target).toBeEnabled();
    expect(target.className).toContain("border-dashed");
    expect(target).toHaveAttribute("data-drop-state", "idle");
    expect(screen.getByText("파일을 여기로 끌어다 놓기")).toBeInTheDocument();
  });

  it("passes a file chosen through the file picker up", () => {
    const onFile = vi.fn();
    render(<UploadTarget onFile={onFile} />);
    fireEvent.change(screen.getByLabelText("명세서 파일"), { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it("lights up while a file is dragged over the page, more so when over the target", () => {
    render(<UploadTarget onFile={vi.fn()} />);
    const target = screen.getByRole("button", { name: "명세서 업로드" });

    fireEvent.dragEnter(window, dragData);
    expect(target).toHaveAttribute("data-drop-state", "ready");
    expect(screen.getByText("여기에 놓으세요")).toBeInTheDocument();

    fireEvent.dragEnter(target, dragData);
    expect(target).toHaveAttribute("data-drop-state", "over");
    fireEvent.dragLeave(target, dragData);
    expect(target).toHaveAttribute("data-drop-state", "ready");
  });

  it("uploads a file dropped on the target, exactly once", () => {
    const onFile = vi.fn();
    render(<UploadTarget onFile={onFile} />);
    const target = screen.getByRole("button", { name: "명세서 업로드" });
    fireEvent.dragEnter(target, dragData); // window까지 올라가 페이지 진입으로도 센다
    fireEvent.drop(target, dragData);
    expect(onFile).toHaveBeenCalledTimes(1);
    expect(onFile).toHaveBeenCalledWith(file);
    expect(target).toHaveAttribute("data-drop-state", "idle");
    expect(screen.getByText("파일을 여기로 끌어다 놓기")).toBeInTheDocument();
  });

  it("uploads a file dropped anywhere else on the page", () => {
    const onFile = vi.fn();
    render(<UploadTarget onFile={onFile} />);
    fireEvent.dragEnter(window, dragData);
    fireEvent.drop(window, dragData);
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it("stays lit until the drag has left the page entirely", () => {
    render(<UploadTarget onFile={vi.fn()} />);
    const target = screen.getByRole("button", { name: "명세서 업로드" });
    fireEvent.dragEnter(window, dragData); // 페이지 진입
    fireEvent.dragEnter(window, dragData); // 자식 요소 진입
    fireEvent.dragLeave(window, dragData); // 자식에서 나옴 — 아직 페이지 안
    expect(target).toHaveAttribute("data-drop-state", "ready");
    fireEvent.dragLeave(window, dragData);
    expect(target).toHaveAttribute("data-drop-state", "idle");
  });

  it("ignores drags that are not files (text, links)", () => {
    const onFile = vi.fn();
    render(<UploadTarget onFile={onFile} />);
    const text = { dataTransfer: { types: ["text/plain"], files: [] } };
    fireEvent.dragEnter(window, text);
    expect(screen.getByRole("button", { name: "명세서 업로드" }))
      .toHaveAttribute("data-drop-state", "idle");
    fireEvent.drop(window, text);
    expect(onFile).not.toHaveBeenCalled();
  });

  it("is busy and takes no file while an upload is in progress", () => {
    const onFile = vi.fn();
    render(<UploadTarget onFile={onFile} uploading />);
    const target = screen.getByRole("button", { name: "업로드 중…" });
    expect(target).toBeDisabled();
    expect(target).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText("명세서 파일")).toBeDisabled();
    fireEvent.dragEnter(window, dragData);
    expect(target).toHaveAttribute("data-drop-state", "idle"); // 놓으라고 권하지 않는다
    fireEvent.drop(window, dragData);
    expect(onFile).not.toHaveBeenCalled();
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
