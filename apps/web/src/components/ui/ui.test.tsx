import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { ErrorText } from "./ErrorText";
import { Select } from "./Select";
import { TextField } from "./TextField";

describe("Button", () => {
  it("test_button_loading_disables_and_marks_busy", () => {
    render(<Button loading>저장</Button>);
    const btn = screen.getByRole("button", { name: "저장" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
  });

  it("test_button_default_is_enabled_solid_primary", () => {
    render(<Button>저장</Button>);
    const btn = screen.getByRole("button", { name: "저장" });
    expect(btn).toBeEnabled();
    expect(btn).not.toHaveAttribute("aria-busy");
    expect(btn).toHaveClass("bg-primary");
  });

  it("test_button_outline_variant_has_border_not_fill", () => {
    render(<Button variant="outline">+ 직접 입력</Button>);
    const cls = screen.getByRole("button", { name: "+ 직접 입력" }).className;
    expect(cls).toContain("border-line-strong");
    expect(cls).not.toContain("bg-primary");
  });

  it("test_button_text_variant_keeps_caller_class", () => {
    render(<Button variant="text" className="shrink-0">닫기</Button>);
    const btn = screen.getByRole("button", { name: "닫기" });
    expect(btn).toHaveClass("text-label-alt", "shrink-0");
    expect(btn).not.toHaveClass("bg-primary");
  });
});

describe("TextField / Select", () => {
  it("test_field_and_select_share_control_style", () => {
    render(
      <>
        <TextField aria-label="금액" className="w-36" />
        <Select aria-label="월"><option>2026-11</option></Select>
      </>,
    );
    const input = screen.getByLabelText("금액");
    const select = screen.getByLabelText("월");
    for (const el of [input, select]) {
      expect(el).toHaveClass("bg-surface-raised", "border-line-strong", "text-sm");
    }
    expect(input).toHaveClass("w-36");
  });
});

describe("Alert / ErrorText", () => {
  it("test_alert_role_follows_tone", () => {
    render(
      <>
        <Alert>실패</Alert>
        <Alert tone="info">제안</Alert>
      </>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("실패");
    expect(screen.getByRole("status")).toHaveTextContent("제안");
  });

  it("test_error_text_is_announced_as_alert", () => {
    render(<ErrorText>이메일 또는 비번 불일치</ErrorText>);
    expect(screen.getByRole("alert")).toHaveTextContent("이메일 또는 비번 불일치");
  });
});
