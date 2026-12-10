import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { renderWithClient } from "../test/renderWithClient";
import type { ConnectionRow } from "../lib/api";

const { connectMock, disconnectMock } = vi.hoisted(() => ({
  connectMock: vi.fn(), disconnectMock: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  connectInstitution: connectMock, disconnectInstitution: disconnectMock,
  fetchConnections: vi.fn().mockResolvedValue({ enabled: true, connections: [] }),
  startSync: vi.fn(), api: {},
}));

import { ConnectionsDialog } from "./ConnectionsDialog";

function row(over: Partial<ConnectionRow> = {}): ConnectionRow {
  return {
    institution: "samsung_card", name: "삼성카드", state: "none",
    last_synced_at: null, last_inserted: null, last_skipped: null,
    expires_at: null, login_failures: 0, error: null, ...over,
  };
}

function open(connections: ConnectionRow[]) {
  return renderWithClient(<ConnectionsDialog open onClose={() => {}} connections={connections} />);
}

function item(name: string) {
  const li = screen.getByText(name).closest("li");
  if (!li) throw new Error(`no list item for ${name}`);
  return within(li as HTMLElement);
}

describe("ConnectionsDialog", () => {
  beforeEach(() => {
    connectMock.mockReset().mockResolvedValue(undefined);
    disconnectMock.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("renders nothing when closed", () => {
    renderWithClient(<ConnectionsDialog open={false} onClose={() => {}} connections={[row()]} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists every card company with its status in words", () => {
    open([
      row(),
      row({ institution: "woori_card", name: "우리카드", state: "connecting" }),
      row({ institution: "nh_card", name: "NH농협카드", state: "syncing" }),
    ]);
    expect(item("삼성카드").getByText("연결 안 됨")).toBeInTheDocument();
    expect(item("우리카드").getByText(/연결하는 중/)).toBeInTheDocument();
    expect(item("NH농협카드").getByText("내역을 가져오는 중…")).toBeInTheDocument();
    // 진행 중인 카드사에는 누를 버튼이 없다
    expect(item("우리카드").queryByRole("button")).toBeNull();
    expect(item("NH농협카드").queryByRole("button")).toBeNull();
  });

  it("shows when a connected card was last fetched and how many rows were new", () => {
    open([row({ state: "connected", last_synced_at: "2026-12-08T14:30:00", last_inserted: 3 })]);
    expect(item("삼성카드").getByText("연결됨 · 12월 8일 14:30에 가져옴 (새 거래 3건)")).toBeInTheDocument();
  });

  it("asks for the card site login only after pressing connect, and sends it", async () => {
    open([row(), row({ institution: "woori_card", name: "우리카드" })]);
    expect(screen.queryByLabelText("카드사 홈페이지 비밀번호")).toBeNull();

    fireEvent.click(item("우리카드").getByRole("button", { name: "연결" }));
    const form = screen.getByRole("form", { name: "우리카드 로그인 정보" });
    const password = within(form).getByLabelText("카드사 홈페이지 비밀번호");
    expect(password).toHaveAttribute("type", "password");
    expect(within(form).getByText(/저장하지 않고/)).toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText("카드사 홈페이지 아이디"), { target: { value: " myid " } });
    fireEvent.change(password, { target: { value: "s3cret!" } });
    fireEvent.click(within(form).getByRole("button", { name: "연결" }));

    await waitFor(() => expect(connectMock).toHaveBeenCalledWith("woori_card", "myid", "s3cret!"));
    // 보낸 뒤에는 입력 칸을 닫고 비운다
    await waitFor(() => expect(screen.queryByLabelText("카드사 홈페이지 비밀번호")).toBeNull());
  });

  it("cancel closes the login form without sending anything", () => {
    open([row()]);
    fireEvent.click(item("삼성카드").getByRole("button", { name: "연결" }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByLabelText("카드사 홈페이지 비밀번호")).toBeNull();
    expect(connectMock).not.toHaveBeenCalled();
  });

  it("explains a rejected request (too many attempts)", async () => {
    connectMock.mockRejectedValue({ response: { status: 429, data: { detail: "TOO_MANY_REQUESTS" } } });
    open([row()]);
    fireEvent.click(item("삼성카드").getByRole("button", { name: "연결" }));
    fireEvent.change(screen.getByLabelText("카드사 홈페이지 아이디"), { target: { value: "id" } });
    fireEvent.change(screen.getByLabelText("카드사 홈페이지 비밀번호"), { target: { value: "pw" } });
    fireEvent.click(within(screen.getByRole("form")).getByRole("button", { name: "연결" }));
    expect(await screen.findByText(/시도가 너무 많습니다/)).toBeInTheDocument();
  });

  it("shows the card company's own message when the last attempt failed", () => {
    open([row({ error: { code: "CF-12801", message: "비밀번호 오류입니다." } })]);
    expect(item("삼성카드").getByText("비밀번호 오류입니다.")).toBeInTheDocument();
  });

  it("says until when a connection lasts", () => {
    const tomorrow = new Date(Date.now() + 86400000);
    tomorrow.setHours(2, 30, 0, 0);
    open([row({ state: "connected", expires_at: tomorrow.toISOString() })]);
    const until = `${tomorrow.getMonth() + 1}월 ${tomorrow.getDate()}일 02:30까지 유지`;
    expect(item("삼성카드").getByText(`연결됨 · ${until}`)).toBeInTheDocument();
    expect(screen.getByText(/연결은 6시간 동안\s+유지되고/)).toBeInTheDocument();
  });

  it("warns how many times the card company rejected the login", () => {
    open([
      row({ login_failures: 2, error: { code: "CF-12801", message: "비밀번호 오류입니다." } }),
      row({ institution: "woori_card", name: "우리카드", login_failures: 3 }),
      row({ institution: "nh_card", name: "NH농협카드" }),
    ]);
    const samsung = item("삼성카드").getByRole("status");
    expect(samsung).toHaveTextContent("주의");
    expect(samsung).toHaveTextContent("연속 2번 거절했습니다");
    expect(samsung).toHaveTextContent("보통 5번 틀리면 계정을 잠급니다");
    expect(samsung).not.toHaveTextContent("카드사 홈페이지에서 직접 로그인");
    expect(item("우리카드").getByRole("status")).toHaveTextContent("카드사 홈페이지에서 직접 로그인");
    expect(item("NH농협카드").queryByRole("status")).toBeNull();
  });

  it("disconnects only after confirming", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    open([row({ state: "connected" })]);

    fireEvent.click(screen.getByRole("button", { name: "삼성카드 연결 해제" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("거래는 그대로 남습니다"));
    expect(disconnectMock).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "삼성카드 연결 해제" }));
    await waitFor(() => expect(disconnectMock.mock.calls[0][0]).toBe("samsung_card"));
  });

  it("explains when disconnecting fails at the lookup service", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    disconnectMock.mockRejectedValue({ response: { status: 502, data: { detail: {
      error: "DISCONNECT_FAILED", code: "CF-00401", message: "토큰 오류" } } } });
    open([row({ state: "connected" })]);
    fireEvent.click(screen.getByRole("button", { name: "삼성카드 연결 해제" }));
    expect(await screen.findByText("연결 해제에 실패했습니다: 토큰 오류")).toBeInTheDocument();
  });
});
