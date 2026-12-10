import { useState, type FormEvent } from "react";
import type { ConnectionRow } from "../lib/api";
import {
  connectionErrorText, connectionRequestError, expiresAtText, loginFailureText, syncedAtText,
} from "../lib/connectionMessages";
import { useConnectInstitution, useDisconnectInstitution } from "../lib/queries";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { ErrorText } from "./ui/ErrorText";
import { TextField } from "./ui/TextField";

function statusText(c: ConnectionRow): string {
  if (c.state === "connecting") return "연결하는 중… (카드사 확인에 30초쯤 걸립니다)";
  if (c.state === "syncing") return "내역을 가져오는 중…";
  if (c.state === "none") return "연결 안 됨";
  const until = c.expires_at ? ` · ${expiresAtText(c.expires_at)}까지 유지` : "";
  if (!c.last_synced_at) return `연결됨${until}`;
  return `연결됨 · ${syncedAtText(c.last_synced_at)}에 가져옴 (새 거래 ${c.last_inserted ?? 0}건)${until}`;
}

/** 카드사 연결 관리. 연결하면 서버가 백그라운드로 로그인을 확인하고 최근 내역을 가져온다 —
 *  진행 상태는 `connections`(useConnections)가 주기적으로 다시 받아 온다. */
export function ConnectionsDialog({ open, onClose, connections }: {
  open: boolean;
  onClose: () => void;
  connections: ConnectionRow[];
}) {
  const connect = useConnectInstitution();
  const disconnect = useDisconnectInstitution();
  // 지금 로그인 정보를 입력 중인 카드사
  const [editing, setEditing] = useState<string | null>(null);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [requestError, setRequestError] = useState<string | null>(null);

  function reset() {
    setEditing(null);
    setLoginId("");
    setPassword("");
  }

  function close() {
    reset();
    setRequestError(null);
    onClose();
  }

  function submit(e: FormEvent, institution: string) {
    e.preventDefault();
    setRequestError(null);
    connect.mutate({ institution, loginId: loginId.trim(), password }, {
      onSuccess: reset,
      onError: (err) => setRequestError(connectionRequestError(err)),
    });
  }

  function remove(c: ConnectionRow) {
    if (!window.confirm(`${c.name} 연결을 해제할까요? 이미 가져온 거래는 그대로 남습니다.`)) return;
    setRequestError(null);
    disconnect.mutate(c.institution, {
      onError: (err) => setRequestError(connectionRequestError(err)),
    });
  }

  return (
    <Dialog open={open} title="카드 연결" onClose={close} className="max-w-lg">
      <p className="mb-4 text-sm text-label-alt">
        카드사를 연결하면 승인내역을 가져옵니다. 처음에는 최근 90일 치를 가져오고,
        그 뒤로는 "지금 가져오기"를 누를 때마다 새 내역만 더합니다. 연결은 6시간 동안
        유지되고, 그 뒤에는 조회 업체에 등록된 로그인 정보가 지워져 다시 연결해야 합니다.
        이미 가져온 거래는 그대로 남습니다.
      </p>
      <ul aria-label="카드사 목록" className="divide-y divide-line">
        {connections.map((c) => {
          const busy = c.state === "connecting" || c.state === "syncing";
          const failures = c.state === "none" ? loginFailureText(c.login_failures) : null;
          return (
            <li key={c.institution} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-label-strong">{c.name}</p>
                  <p className="text-xs text-label-alt" aria-live="polite">{statusText(c)}</p>
                </div>
                {c.state === "none" && editing !== c.institution && (
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => { reset(); setRequestError(null); setEditing(c.institution); }}
                  >
                    연결
                  </Button>
                )}
                {c.state === "connected" && (
                  <Button
                    variant="text"
                    type="button"
                    loading={disconnect.isPending && disconnect.variables === c.institution}
                    onClick={() => remove(c)}
                    aria-label={`${c.name} 연결 해제`}
                  >
                    연결 해제
                  </Button>
                )}
              </div>
              {c.error && !busy && (
                <ErrorText>{connectionErrorText(c.error)}</ErrorText>
              )}
              {failures && (
                <p role="status" className="mt-1 text-sm text-cautionary">
                  <span className="font-medium">주의</span> · {failures}
                </p>
              )}
              {c.state === "none" && editing === c.institution && (
                <form
                  className="mt-3 space-y-2"
                  aria-label={`${c.name} 로그인 정보`}
                  onSubmit={(e) => submit(e, c.institution)}
                >
                  <TextField
                    className="w-full"
                    aria-label="카드사 홈페이지 아이디"
                    placeholder="카드사 홈페이지 아이디"
                    autoComplete="off"
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    required
                  />
                  <TextField
                    className="w-full"
                    type="password"
                    aria-label="카드사 홈페이지 비밀번호"
                    placeholder="카드사 홈페이지 비밀번호"
                    autoComplete="off"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <p className="text-xs text-label-alt">
                    {c.name} 홈페이지에 로그인할 때 쓰는 아이디와 비밀번호입니다(결제 비밀번호 아님).
                    비밀번호는 이 서비스에 저장하지 않고, 암호화해서 조회 업체(CODEF)에만 전달합니다.
                    조회 업체에서도 6시간 뒤 지워집니다. 여러 번 틀리면 카드사 계정이 잠길 수 있습니다.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button variant="text" type="button" onClick={reset}>취소</Button>
                    <Button type="submit" loading={connect.isPending}>연결</Button>
                  </div>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {requestError && <ErrorText>{requestError}</ErrorText>}
    </Dialog>
  );
}
