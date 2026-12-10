import { describe, it, expect } from "vitest";
import type { ConnectionRow } from "./api";
import {
  connectionErrorText, connectionRequestError, expiresAtText, finishedMessage, loginFailureText,
} from "./connectionMessages";

function row(over: Partial<ConnectionRow> = {}): ConnectionRow {
  return {
    institution: "samsung_card", name: "삼성카드", state: "connected",
    last_synced_at: null, last_inserted: 0, last_skipped: 0,
    expires_at: null, login_failures: 0, error: null, ...over,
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

describe("expiresAtText", () => {
  const now = new Date(2026, 11, 8, 14, 30);
  it("says 오늘 when the connection ends the same day", () => {
    expect(expiresAtText(new Date(2026, 11, 8, 20, 30).toISOString(), now)).toBe("오늘 20:30");
  });
  it("gives the date when it ends after midnight", () => {
    expect(expiresAtText(new Date(2026, 11, 9, 2, 5).toISOString(), now)).toBe("12월 9일 02:05");
  });
});

describe("loginFailureText", () => {
  it("says nothing when the login was never rejected", () => {
    expect(loginFailureText(0)).toBeNull();
  });
  it("counts rejections and reminds when the card company locks", () => {
    expect(loginFailureText(1)).toBe(
      "이 카드사가 로그인 정보를 연속 1번 거절했습니다. 카드사는 보통 5번 틀리면 계정을 잠급니다.");
  });
  it("asks to check on the card site from the third rejection", () => {
    expect(loginFailureText(2)).not.toMatch(/직접 로그인/);
    expect(loginFailureText(3)).toMatch(/카드사 홈페이지에서 직접 로그인해 확인/);
  });
});
