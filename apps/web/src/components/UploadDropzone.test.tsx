import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { UploadDropzone } from "./UploadDropzone";

const file = new File(["x"], "samsung.xlsx");

function drop(el: HTMLElement) {
  fireEvent.drop(el, { dataTransfer: { files: [file] } });
}

describe("UploadDropzone", () => {
  it("shows no progress bar while idle and passes a dropped file up", () => {
    const onFile = vi.fn();
    render(<UploadDropzone onFile={onFile} />);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    drop(screen.getByText(/드래그하거나 클릭/));
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it("shows transfer percent while the file is being sent", () => {
    render(<UploadDropzone onFile={vi.fn()} uploading progress={0.42} fileName="samsung.xlsx" />);
    const bar = screen.getByRole("progressbar", { name: "업로드 진행" });
    expect(bar).toHaveAttribute("aria-valuenow", "42");
    expect(screen.getByText("올리는 중 42%")).toBeInTheDocument();
    expect(screen.getByText("samsung.xlsx")).toBeInTheDocument();
  });

  it("switches to an indeterminate bar once the server is processing", () => {
    // 전송 100% 이후(progress=1)와 진행률을 모를 때(null) 모두 "분석 중"
    const { rerender } = render(<UploadDropzone onFile={vi.fn()} uploading progress={1} />);
    expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
    expect(screen.getByText("거래 분석 중…")).toBeInTheDocument();
    rerender(<UploadDropzone onFile={vi.fn()} uploading progress={null} />);
    expect(screen.getByText("거래 분석 중…")).toBeInTheDocument();
  });

  it("ignores new files while an upload is in progress", () => {
    const onFile = vi.fn();
    render(<UploadDropzone onFile={onFile} uploading />);
    drop(screen.getByText(/드래그하거나 클릭/));
    expect(onFile).not.toHaveBeenCalled();
  });
});
