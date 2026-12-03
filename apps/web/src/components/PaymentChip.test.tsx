import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PaymentChip } from "./PaymentChip";

const OPTIONS = ["cash", "transfer", "card:woori:6247", "card"];
const NAMES = { "card:woori:6247": "생활비 카드" };

function renderChip(props: Partial<Parameters<typeof PaymentChip>[0]> = {}) {
  const onChange = vi.fn();
  render(
    <PaymentChip
      method="card:woori:6247" isOverridden={false} options={OPTIONS} names={NAMES}
      onChange={onChange} {...props}
    />,
  );
  return onChange;
}

describe("PaymentChip", () => {
  it("shows the current method by its label", () => {
    renderChip({ method: "unknown" });
    expect(screen.getByRole("button", { name: "결제수단: 미지정" })).toBeInTheDocument();
  });

  it("lists the options and reports the picked one", () => {
    const onChange = renderChip();
    fireEvent.click(screen.getByRole("button", { name: "결제수단: 생활비 카드" }));
    fireEvent.click(screen.getByRole("button", { name: /계좌이체$/ }));
    expect(onChange).toHaveBeenCalledWith("transfer");
    expect(screen.queryByRole("button", { name: /계좌이체$/ })).not.toBeInTheDocument();
  });

  it("does nothing when the current method is picked again", () => {
    const onChange = renderChip();
    fireEvent.click(screen.getByRole("button", { name: "결제수단: 생활비 카드" }));
    fireEvent.click(screen.getByRole("button", { name: /✓ 생활비 카드/ }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("offers reset to automatic only when the user set the method", () => {
    const onChange = renderChip({ method: "cash", isOverridden: true });
    fireEvent.click(screen.getByRole("button", { name: "결제수단: 현금" }));
    fireEvent.click(screen.getByRole("button", { name: "자동으로 되돌리기" }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("hides reset when the method is the automatic one", () => {
    renderChip();
    fireEvent.click(screen.getByRole("button", { name: "결제수단: 생활비 카드" }));
    expect(screen.queryByRole("button", { name: "자동으로 되돌리기" })).not.toBeInTheDocument();
  });
});
