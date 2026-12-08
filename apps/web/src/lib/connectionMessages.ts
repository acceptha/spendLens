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
