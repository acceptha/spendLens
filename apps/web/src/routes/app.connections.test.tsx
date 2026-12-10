import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { renderWithClient } from "../test/renderWithClient";
import { useAuth } from "../stores/auth";

const { fetchTransactionsMock, fetchConnectionsMock, startSyncMock } = vi.hoisted(() => ({
  fetchTransactionsMock: vi.fn(), fetchConnectionsMock: vi.fn(), startSyncMock: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  fetchCategories: vi.fn().mockResolvedValue([]),
  fetchBuiltinCategories: vi.fn().mockResolvedValue([]),
  fetchTransactions: fetchTransactionsMock,
  fetchMonths: vi.fn(() => Promise.resolve([])),
  fetchPaymentMethods: vi.fn().mockResolvedValue([]),
  fetchConnections: fetchConnectionsMock, startSync: startSyncMock,
  connectInstitution: vi.fn(), disconnectInstitution: vi.fn(),
  api: { post: vi.fn() },
}));

import { AppPage } from "./app";

function card(state: string, over: Record<string, unknown> = {}) {
  return {
    institution: "samsung_card", name: "삼성카드", state,
    last_synced_at: null, last_inserted: null, last_skipped: null,
    expires_at: null, login_failures: 0, error: null, ...over,
  };
}

function renderPage() {
  return renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
}

describe("AppPage card connections", () => {
  beforeEach(() => {
    fetchTransactionsMock.mockReset().mockResolvedValue([]);
    fetchConnectionsMock.mockReset();
    startSyncMock.mockReset().mockResolvedValue({ started: ["samsung_card"] });
    useAuth.getState().setAccess("test-token");
  });

  it("hides the card buttons when the server has no lookup service keys", async () => {
    fetchConnectionsMock.mockResolvedValue({ enabled: false, connections: [] });
    renderPage();
    await waitFor(() => expect(fetchConnectionsMock).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "카드 연결" })).toBeNull();
    expect(screen.queryByRole("button", { name: "지금 가져오기" })).toBeNull();
  });

  it("offers to connect, and to fetch only once a card is connected", async () => {
    fetchConnectionsMock.mockResolvedValue({ enabled: true, connections: [card("none")] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "카드 연결" }));
    expect(screen.getByRole("dialog", { name: "카드 연결" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "지금 가져오기" })).toBeNull();
  });

  it("fetches on demand, waits for the background job, then reloads and reports", async () => {
    fetchConnectionsMock.mockResolvedValue({ enabled: true, connections: [card("connected")] });
    renderPage();
    const button = await screen.findByRole("button", { name: "지금 가져오기" });
    const txnCallsBefore = fetchTransactionsMock.mock.calls.length;

    // 요청 직후에는 진행 중, 그다음 물었을 때는 끝나 있다.
    fetchConnectionsMock
      .mockResolvedValueOnce({ enabled: true, connections: [card("syncing")] })
      .mockResolvedValue({ enabled: true, connections: [card("connected", { last_inserted: 7 })] });
    fireEvent.click(button);

    expect(await screen.findByRole("button", { name: "가져오는 중…" })).toBeDisabled();
    expect(await screen.findByText("카드 내역 7건을 가져왔습니다", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(startSyncMock).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(fetchTransactionsMock.mock.calls.length).toBeGreaterThan(txnCallsBefore));
    expect(screen.getByRole("button", { name: "지금 가져오기" })).toBeEnabled();
  }, 10000);

  it("reports a failed fetch with the card company's message", async () => {
    fetchConnectionsMock.mockResolvedValue({ enabled: true, connections: [card("connected")] });
    renderPage();
    const button = await screen.findByRole("button", { name: "지금 가져오기" });
    fetchConnectionsMock
      .mockResolvedValueOnce({ enabled: true, connections: [card("syncing")] })
      .mockResolvedValue({ enabled: true, connections: [
        card("connected", { error: { code: "CF-12100", message: "카드사 점검 중입니다." } })] });
    fireEvent.click(button);
    expect(await screen.findByText("삼성카드: 카드사 점검 중입니다.", {}, { timeout: 5000 }))
      .toBeInTheDocument();
  }, 10000);

  it("asks to reconnect when the six hours ran out while the page was open", async () => {
    fetchConnectionsMock.mockResolvedValue({ enabled: true, connections: [card("connected")] });
    startSyncMock.mockResolvedValue({ started: [] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "지금 가져오기" }));
    expect(await screen.findByText(/카드 연결 시간이 끝났습니다/)).toBeInTheDocument();
  });

  it("explains when fetching is refused for too many requests", async () => {
    fetchConnectionsMock.mockResolvedValue({ enabled: true, connections: [card("connected")] });
    startSyncMock.mockRejectedValue({ response: { status: 429 } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "지금 가져오기" }));
    expect(await screen.findByText(/시도가 너무 많습니다/)).toBeInTheDocument();
  });
});
