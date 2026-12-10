import type { ConnectionRow } from "./api";

/** 연결·가져오기 요청 자체가 거절됐을 때(HTTP 오류)의 안내. */
export function connectionRequestError(err: unknown): string {
  const res = (err as { response?: { status?: number; data?: { detail?: unknown } } })?.response;
  if (res?.status === 429) return "시도가 너무 많습니다. 한 시간쯤 뒤에 다시 해주세요.";
  if (res?.status === 409) return "이 카드사는 지금 처리 중입니다. 잠시 뒤 다시 해주세요.";
  const detail = res?.data?.detail as { error?: string; message?: string } | string | undefined;
  if (typeof detail === "object" && detail?.error === "DISCONNECT_FAILED") {
    return detail.message
      ? `연결 해제에 실패했습니다: ${detail.message}`
      : "연결 해제에 실패했습니다. 잠시 뒤 다시 해주세요.";
  }
  return "요청에 실패했습니다. 잠시 뒤 다시 해주세요.";
}

/** 백그라운드 작업(연결·가져오기)이 남긴 오류 — 카드사가 준 설명이 있으면 그대로 보여준다. */
export function connectionErrorText(error: NonNullable<ConnectionRow["error"]>): string {
  if (error.code === "INTERNAL") return "처리 중 문제가 생겼습니다. 잠시 뒤 다시 해주세요.";
  if (error.code === "PROVIDER_UNREACHABLE") return "조회 서비스에 연결하지 못했습니다. 잠시 뒤 다시 해주세요.";
  return error.message || `오류가 발생했습니다 (${error.code}).`;
}

/** "12월 8일 14:30" */
export function syncedAtText(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hh}:${mm}`;
}

/** 연결이 끝나는 시각 — "오늘 20:30" 또는 날짜가 넘어가면 "12월 9일 02:30". */
export function expiresAtText(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const sameDay = d.getFullYear() === now.getFullYear()
    && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (!sameDay) return syncedAtText(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `오늘 ${hh}:${mm}`;
}

/** 카드사는 로그인 정보를 여러 번(보통 5번) 틀리면 계정을 잠근다. 이 서비스로 시도한 것만 센다. */
export const LOGIN_FAILURES_BEFORE_LOCK = 5;

/** 카드사가 로그인 정보를 거절한 횟수 안내. 한 번도 없으면 null. */
export function loginFailureText(failures: number): string | null {
  if (failures <= 0) return null;
  const base = `이 카드사가 로그인 정보를 연속 ${failures}번 거절했습니다. `
    + `카드사는 보통 ${LOGIN_FAILURES_BEFORE_LOCK}번 틀리면 계정을 잠급니다.`;
  return failures >= 3
    ? `${base} 다시 시도하기 전에 카드사 홈페이지에서 직접 로그인해 확인해 주세요.`
    : base;
}

/** 가져오기를 눌렀는데 시작된 카드사가 없을 때 — 연결 유지 시간이 지난 것이다. */
export const NOTHING_TO_SYNC_TEXT = "카드 연결 시간이 끝났습니다. 카드 연결에서 다시 연결해 주세요.";

/** 끝난 작업들을 알림 한 줄로. 실패가 하나라도 있으면 실패를 알린다. */
export function finishedMessage(finished: ConnectionRow[]): { tone: "positive" | "negative"; text: string } {
  const failed = finished.filter((c) => c.error);
  if (failed.length > 0) {
    const c = failed[0];
    return { tone: "negative", text: `${c.name}: ${connectionErrorText(c.error!)}` };
  }
  const added = finished.reduce((n, c) => n + (c.last_inserted ?? 0), 0);
  return {
    tone: "positive",
    text: added > 0 ? `카드 내역 ${added.toLocaleString()}건을 가져왔습니다` : "새로 가져올 카드 내역이 없습니다",
  };
}
