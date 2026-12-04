import { describe, it, expect, vi, afterEach } from "vitest";
import { api, fetchTransactions, type TransactionRow } from "./api";

function rows(n: number, from = 0): TransactionRow[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `t${from + i}`, txn_date: "2026-04-01", txn_time: null, amount: "1000",
    merchant_raw: "가게", category: "shopping", auto_category: "shopping",
    user_category_override: null, effective_category: "shopping",
  }));
}

describe("fetchTransactions", () => {
  afterEach(() => vi.restoreAllMocks());

  it("splits a large limit into server-sized pages and concatenates them", async () => {
    const get = vi.spyOn(api, "get")
      .mockResolvedValueOnce({ data: rows(200) })
      .mockResolvedValueOnce({ data: rows(200, 200) });

    const result = await fetchTransactions({ limit: 400, month: "2026-04" });

    expect(result).toHaveLength(400);
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      "/transactions?month=2026-04&limit=200&offset=0",
      "/transactions?month=2026-04&limit=200&offset=200",
    ]);
  });

  it("stops early when the server returns a short page", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValueOnce({ data: rows(37) });

    const result = await fetchTransactions({ limit: 600 });

    expect(result).toHaveLength(37);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
