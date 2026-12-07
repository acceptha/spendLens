import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../stores/auth";
import { Button } from "../components/ui/Button";
import { ErrorText } from "../components/ui/ErrorText";
import { TextField } from "../components/ui/TextField";

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [pwd, setPwd] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const setAccess = useAuth((s) => s.setAccess);
  const nav = useNavigate();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const resp = await api.post("/auth/login", { email, password: pwd });
      setAccess(resp.data.access_token);
      nav("/app");
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      setErr(
        status === 401
          ? "이메일 또는 비번 불일치"
          : status === 429
            ? "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해주세요."
            : "로그인에 실패했습니다. 잠시 후 다시 시도해주세요.",
      );
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-8">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3">
        <h2 className="text-2xl font-bold text-label-strong mb-2">로그인</h2>
        <TextField size="lg" className="w-full"
               placeholder="이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField size="lg" className="w-full" type="password"
               placeholder="비번" value={pwd} onChange={(e) => setPwd(e.target.value)} />
        {err && <ErrorText>{err}</ErrorText>}
        <Button size="lg" className="w-full">로그인</Button>
        <p className="text-sm text-label-alt mt-2">
          계정이 없으신가요?{" "}
          <Link to="/signup" className="underline">회원가입</Link>
        </p>
      </form>
    </div>
  );
}
