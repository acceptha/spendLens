import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { Toast } from "./Toast";

describe("Toast", () => {
  afterEach(() => vi.useRealTimers());

  it("announces success as status with a text badge (not color alone)", () => {
    render(<Toast onClose={vi.fn()}>3건 추가</Toast>);
    const toast = screen.getByRole("status");
    expect(toast).toHaveTextContent("완료");
    expect(toast).toHaveTextContent("3건 추가");
  });

  it("announces failure as alert", () => {
    render(<Toast tone="negative" onClose={vi.fn()}>업로드에 실패했습니다.</Toast>);
    expect(screen.getByRole("alert")).toHaveTextContent("실패");
  });

  it("closes itself after the duration and on the close button", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Toast onClose={onClose} duration={5000}>완료</Toast>);
    act(() => { vi.advanceTimersByTime(4999); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
