import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { renderWithClient } from "../test/renderWithClient";
import { useAuth } from "../stores/auth";
import { CATEGORIES } from "../components/CategoryChip";
import { categoryLabel } from "../lib/categories";

const FIRST_CATEGORY = CATEGORIES[0]; // "food"
const FIRST_CATEGORY_LABEL = categoryLabel(FIRST_CATEGORY); // "식비"

const {
  fetchTransactionsMock, patchCategoryMock, applyMock, postMock,
  fetchPaymentMethodsMock, patchPaymentMethodMock,
} = vi.hoisted(() => ({
  fetchTransactionsMock: vi.fn(), patchCategoryMock: vi.fn(), applyMock: vi.fn(),
  postMock: vi.fn(), fetchPaymentMethodsMock: vi.fn(), patchPaymentMethodMock: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  fetchCategories: vi.fn().mockResolvedValue([]),
  fetchConnections: vi.fn().mockResolvedValue({ enabled: false, connections: [] }),
  fetchBuiltinCategories: vi.fn().mockResolvedValue([]),
  fetchTransactions: fetchTransactionsMock,
  fetchMonths: vi.fn(() => Promise.resolve([])),
  fetchSummary: vi.fn(), fetchByCategory: vi.fn(),
  fetchCashflowByMonth: vi.fn(), fetchByCostType: vi.fn(), fetchTopMerchants: vi.fn(),
  fetchInsight: vi.fn(), generateInsight: vi.fn(),
  patchCategory: patchCategoryMock,
  applyCategoryToMerchant: applyMock, createTransaction: vi.fn(), api: { post: postMock },
  fetchPaymentMethods: fetchPaymentMethodsMock, patchPaymentMethod: patchPaymentMethodMock,
}));

import { AppPage } from "./app";

describe("AppPage", () => {
  beforeEach(() => {
    fetchTransactionsMock.mockReset().mockResolvedValue([]);
    fetchPaymentMethodsMock.mockReset().mockResolvedValue([]);
    patchPaymentMethodMock.mockReset().mockResolvedValue(undefined);
    patchCategoryMock.mockReset();
    applyMock.mockReset();
    postMock.mockReset();
    useAuth.getState().setAccess("test-token"); // 인증 상태 → /login 리다이렉트 방지
  });

  it("debounces search: only the final value triggers a fetch", async () => {
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    await waitFor(() => expect(fetchTransactionsMock).toHaveBeenCalled());

    const box = screen.getByPlaceholderText(/가맹점/);
    fireEvent.change(box, { target: { value: "c" } });
    fireEvent.change(box, { target: { value: "co" } });
    fireEvent.change(box, { target: { value: "cof" } });

    await waitFor(
      () => expect(fetchTransactionsMock).toHaveBeenCalledWith(
        expect.objectContaining({ search: "cof" }),
      ),
      { timeout: 1500 },
    );
    const calledSearches = fetchTransactionsMock.mock.calls.map(([f]) => f.search);
    expect(calledSearches).not.toContain("c");
    expect(calledSearches).not.toContain("co");
  });

  it("refetches immediately when a category filter changes (not debounced)", async () => {
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    await waitFor(() => expect(fetchTransactionsMock).toHaveBeenCalled());
    const callsBefore = fetchTransactionsMock.mock.calls.length;

    // open the category dropdown and toggle one category
    fireEvent.click(screen.getByLabelText("카테고리 선택"));
    fireEvent.click(screen.getByLabelText(FIRST_CATEGORY_LABEL));

    // immediate (no 300ms wait) — a new fetch with the category should fire quickly
    await waitFor(
      () => expect(fetchTransactionsMock.mock.calls.length).toBeGreaterThan(callsBefore),
      { timeout: 200 },
    );
    const lastFilters = fetchTransactionsMock.mock.calls.at(-1)![0];
    expect(lastFilters.category).toContain(FIRST_CATEGORY);
  });

  it("shows an error banner when transactions fail to load", async () => {
    fetchTransactionsMock.mockReset().mockRejectedValue(new Error("boom"));
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/오류가 발생/));
  });

  it("prefills the category filter from the ?category= query param", async () => {
    renderWithClient(
      <MemoryRouter initialEntries={["/app?category=snack"]}>
        <AppPage />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(fetchTransactionsMock).toHaveBeenCalledWith(
        expect.objectContaining({ category: ["snack"] }),
      ),
    );
  });

  it("keeps the previous transaction list visible during a filter transition (keepPreviousData)", async () => {
    // first load resolves with one row
    fetchTransactionsMock.mockResolvedValueOnce([
      {
        id: "old-1",
        txn_date: "2026-05-01",
        txn_time: null,
        amount: "1000",
        merchant_raw: "OLD_MERCHANT",
        category: "snack",
        auto_category: "snack",
        user_category_override: null,
        effective_category: "snack",
        card_last4: null,
        is_canceled: false,
      },
    ]);
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/OLD_MERCHANT/)).toBeInTheDocument());

    // next fetch (triggered by a category change) is held pending
    let resolveSecond!: (rows: unknown[]) => void;
    fetchTransactionsMock.mockReturnValueOnce(new Promise((res) => { resolveSecond = res; }));

    fireEvent.click(screen.getByLabelText("카테고리 선택"));
    fireEvent.click(screen.getByLabelText(FIRST_CATEGORY_LABEL));

    // while the new fetch is pending, the OLD row must still be in the DOM (keepPreviousData)
    await waitFor(() => expect(fetchTransactionsMock.mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByText(/OLD_MERCHANT/)).toBeInTheDocument();

    // resolve the second fetch to avoid an unhandled pending promise
    resolveSecond([]);
  });

  describe("same-merchant bulk apply", () => {
    const row = {
      id: "t1", txn_date: "2026-10-01", txn_time: null, amount: "4500",
      merchant_raw: "스타벅스 강남점", category: "unknown", auto_category: "unknown",
      user_category_override: null, effective_category: "unknown",
    };

    async function changeToCoffee() {
      fetchTransactionsMock.mockResolvedValue([row]);
      renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
      fireEvent.click(await screen.findByRole("button", { name: /카테고리: 미분류/ }));
      fireEvent.click(screen.getByRole("button", { name: /^\s*간식$/ }));
    }

    it("sends one PATCH and offers to apply to the same merchant", async () => {
      patchCategoryMock.mockResolvedValue({ same_merchant_pending: 3, merchant: "스타벅스" });
      applyMock.mockResolvedValue({ updated: 3 });
      await changeToCoffee();

      expect(await screen.findByText("같은 가맹점 '스타벅스' 거래 3건도 '간식'으로 바꿀까요?"))
        .toBeInTheDocument();
      expect(patchCategoryMock).toHaveBeenCalledTimes(1);
      expect(patchCategoryMock).toHaveBeenCalledWith("t1", "snack");

      fireEvent.click(screen.getByRole("button", { name: "모두 변경" }));
      await waitFor(() => expect(applyMock).toHaveBeenCalledWith("t1"));
      expect(await screen.findByText("3건 변경됨")).toBeInTheDocument();
    });

    it("dismiss closes the offer without applying", async () => {
      patchCategoryMock.mockResolvedValue({ same_merchant_pending: 2, merchant: "스타벅스" });
      await changeToCoffee();
      fireEvent.click(await screen.findByRole("button", { name: "닫기" }));
      expect(screen.queryByText(/같은 가맹점/)).toBeNull();
      expect(applyMock).not.toHaveBeenCalled();
    });

    it("no offer when there is nothing else to change", async () => {
      patchCategoryMock.mockResolvedValue({ same_merchant_pending: 0, merchant: "스타벅스" });
      await changeToCoffee();
      await waitFor(() => expect(patchCategoryMock).toHaveBeenCalled());
      expect(screen.queryByText(/같은 가맹점/)).toBeNull();
    });
  });

  it("offers 더 보기 when a full page came back, and asks for the next page", async () => {
    const row = (i: number) => ({
      id: `t${i}`, txn_date: "2026-04-01", txn_time: null, amount: "1000",
      merchant_raw: `가게${i}`, category: "shopping", auto_category: "shopping",
      user_category_override: null, effective_category: "shopping",
    });
    fetchTransactionsMock.mockResolvedValue(Array.from({ length: 200 }, (_, i) => row(i)));
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);

    expect(await screen.findByText("200건 표시 중")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    await waitFor(() =>
      expect(fetchTransactionsMock).toHaveBeenCalledWith(expect.objectContaining({ limit: 400 })),
    );
  });

  it("hides 더 보기 when everything is already shown", async () => {
    fetchTransactionsMock.mockResolvedValue([{
      id: "t1", txn_date: "2026-04-01", txn_time: null, amount: "1000",
      merchant_raw: "가게", category: "shopping", auto_category: "shopping",
      user_category_override: null, effective_category: "shopping",
    }]);
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    expect(await screen.findByText("1건 표시 중")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
  });

  it("shows a loading bar while uploading, then a completion toast", async () => {
    let finish!: (v: unknown) => void;
    postMock.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText("명세서 파일"), {
      target: { files: [new File(["x"], "samsung.xlsx")] },
    });
    expect(await screen.findByRole("progressbar", { name: "업로드 진행" })).toBeInTheDocument();
    expect(screen.getByText("samsung.xlsx")).toBeInTheDocument();

    finish({ data: { uploaded: 12, skipped: 3 } });
    const toast = await screen.findByRole("status");
    expect(toast).toHaveTextContent("완료");
    expect(toast).toHaveTextContent("12건 추가, 이미 있던 3건은 건너뜀");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("shows a failure toast with the reason when the upload is rejected", async () => {
    postMock.mockRejectedValue({
      response: { status: 400, data: { detail: { error: "UNKNOWN_CARD_FORMAT" } } },
    });
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText("명세서 파일"), {
      target: { files: [new File(["x"], "etc.xlsx")] },
    });
    const toast = await screen.findByRole("alert");
    expect(toast).toHaveTextContent("실패");
    expect(toast).toHaveTextContent("지원하지 않는 명세서 형식입니다");
  });

  it("puts manual entry at the start of the filter row, before the month filter", async () => {
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "명세서 업로드" })).toBeInTheDocument();
    const manual = screen.getByRole("button", { name: "+ 직접 입력" });
    const month = screen.getByLabelText("월 선택");
    expect(manual.compareDocumentPosition(month) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(manual.parentElement).toBe(month.parentElement);
  });

  it("toggles the manual entry form below the filter row", async () => {
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    const manual = screen.getByRole("button", { name: "+ 직접 입력" });
    expect(manual).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(manual);
    expect(manual).toHaveAttribute("aria-expanded", "true");
    const form = screen.getByRole("form", { name: "거래 직접 입력" });
    expect(manual.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(manual);
    expect(screen.queryByRole("form", { name: "거래 직접 입력" })).not.toBeInTheDocument();
  });

  it("opens category management from the category filter", async () => {
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    expect(screen.queryByRole("region", { name: "카테고리 관리" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("카테고리 선택"));
    fireEvent.click(screen.getByRole("button", { name: "+ 카테고리 추가·관리" }));
    expect(screen.getByRole("dialog", { name: "카테고리 관리" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog", { name: "카테고리 관리" })).not.toBeInTheDocument();
  });

  it("shows the big upload box only when there are no transactions at all", async () => {
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    expect(await screen.findByText("아직 거래가 없습니다.")).toBeInTheDocument();
    expect(screen.getByText(/드래그하거나 클릭/)).toBeInTheDocument();
  });

  it("says nothing matched instead of the upload box when a filter is on", async () => {
    renderWithClient(
      <MemoryRouter initialEntries={["/app?category=snack"]}><AppPage /></MemoryRouter>,
    );
    expect(await screen.findByText("조건에 맞는 거래가 없습니다.")).toBeInTheDocument();
    expect(screen.queryByText("아직 거래가 없습니다.")).not.toBeInTheDocument();
  });

  it("uploads a file dropped anywhere on the page", async () => {
    postMock.mockResolvedValue({ data: { uploaded: 2, skipped: 0 } });
    renderWithClient(<MemoryRouter><AppPage /></MemoryRouter>);
    const file = new File(["x"], "woori.xlsx");
    fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"], files: [file] } });
    expect(await screen.findByText("여기에 놓으세요")).toBeInTheDocument();
    fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [file] } });
    expect(await screen.findByRole("status")).toHaveTextContent("완료");
    expect(screen.queryByText("여기에 놓으세요")).not.toBeInTheDocument();
    expect(postMock).toHaveBeenCalledTimes(1);
  });
});
