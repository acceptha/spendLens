import { describe, it, expect } from "vitest";
import type { ConnectionRow } from "./api";
import { connectionErrorText, connectionRequestError, finishedMessage } from "./connectionMessages";

function row(over: Partial<ConnectionRow> = {}): ConnectionRow {
  return {
    institution: "samsung_card", name: "삼성카드", state: "connected",
    last_synced_at: null, last_inserted: 0, last_skipped: 0, error: null, ...over,
  };
}

describe("connectionErrorText", () => {
  it("prefers the card company's message, falls back to the code", () => {
    expect(connectionErrorText({ code: "CF-12801", message: "비밀번호 오류입니다." })).toBe("비밀번호 오류입니다.");
    expect(connectionErrorText({ code: "CF-99999", message: "" })).toBe("오류가 발생했습니다 (CF-99999).");
  });

  it("hides internal errors behind a plain sentence", () => {
    expect(connectionErrorText({ code: "INTERNAL", message: "" })).toMatch(/문제가 생겼습니다/);
    expect(connectionErrorText({ code: "PROVIDER_UNREACHABLE", message: "ConnectTimeout" }))
      .toMatch(/연결하지 못했습니다/);
  });
});

describe("connectionRequestError", () => {
  it("maps status codes to guidance", () => {
    expect(connectionRequestError({ response: { status: 429 } })).toMatch(/시도가 너무 많습니다/);
    expect(connectionRequestError({ response: { status: 409 } })).toMatch(/처리 중/);
    expect(connectionRequestError(new Error("network"))).toMatch(/요청에 실패/);
  });
});

describe("finishedMessage", () => {
  it("adds up new rows across cards", () => {
    expect(finishedMessage([row({ last_inserted: 1200 }), row({ last_inserted: 34 })]))
      .toEqual({ tone: "positive", text: "카드 내역 1,234건을 가져왔습니다" });
  });

  it("says so when nothing was new", () => {
    expect(finishedMessage([row()])).toEqual({ tone: "positive", text: "새로 가져올 카드 내역이 없습니다" });
  });

  it("reports a failure even if another card succeeded", () => {
    const msg = finishedMessage([
      row({ last_inserted: 5 }),
      row({ name: "우리카드", error: { code: "CF-12100", message: "카드사 점검 중입니다." } }),
    ]);
    expect(msg).toEqual({ tone: "negative", text: "우리카드: 카드사 점검 중입니다." });
  });
});
