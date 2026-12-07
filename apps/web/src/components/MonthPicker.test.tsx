import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("../lib/month", () => ({ currentMonthKST: () => "2026-12" }));

import { MonthPicker } from "./MonthPicker";

function renderPicker(month = "2026-09") {
  const onSelect = vi.fn();
  render(<MonthPicker month={month} monthsWithData={["2026-09", "2026-08", "2025-11"]} onSelect={onSelect} />);
  return onSelect;
}

function open() {
  fireEvent.click(screen.getByRole("button", { name: "2026년 9월" }));
}

describe("MonthPicker", () => {
  it("shows the month as the heading and stays closed until clicked", () => {
    renderPicker();
    expect(screen.getByRole("heading", { name: "2026년 9월" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "달 고르기" })).toBeNull();
  });

  it("jumps to the month that was picked and closes", () => {
    const onSelect = renderPicker();
    open();
    fireEvent.click(screen.getByRole("button", { name: "2026년 3월" }));
    expect(onSelect).toHaveBeenCalledWith("2026-03");
    expect(screen.queryByRole("dialog", { name: "달 고르기" })).toBeNull();
  });

  it("moves between years", () => {
    const onSelect = renderPicker();
    open();
    fireEvent.click(screen.getByRole("button", { name: "이전 해" }));
    expect(screen.getByText("2025년")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2025년 11월, 거래 있음" }));
    expect(onSelect).toHaveBeenCalledWith("2025-11");
  });

  it("marks the month being viewed and the months that have transactions", () => {
    renderPicker();
    open();
    expect(screen.getByRole("button", { name: "2026년 9월, 거래 있음" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "2026년 8월, 거래 있음" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "2026년 7월" })).toBeInTheDocument();
  });

  it("goes back to this month", () => {
    const onSelect = renderPicker();
    open();
    fireEvent.click(screen.getByRole("button", { name: "이번 달" }));
    expect(onSelect).toHaveBeenCalledWith("2026-12");
  });

  it("does nothing when the month being viewed is picked again, and closes on Escape", () => {
    const onSelect = renderPicker();
    open();
    fireEvent.click(screen.getByRole("button", { name: "2026년 9월, 거래 있음" }));
    expect(onSelect).not.toHaveBeenCalled();
    open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "달 고르기" })).toBeNull();
  });

  it("starts from the viewed month's year each time it opens", () => {
    renderPicker();
    open();
    fireEvent.click(screen.getByRole("button", { name: "다음 해" }));
    fireEvent.keyDown(document, { key: "Escape" });
    open();
    expect(screen.getByText("2026년")).toBeInTheDocument();
  });
});
