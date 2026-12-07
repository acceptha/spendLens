import { Link } from "react-router-dom";

export function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-6 p-8">
      <h1 className="text-5xl font-bold">spendLens</h1>
      <p className="text-label-alt text-center max-w-xl">
        광고 없는 가계부 · 데이터는 내 서버 · AI 코칭
      </p>
      <div className="flex gap-4">
        <Link to="/guest" className="px-6 py-3 bg-primary text-primary-on font-medium rounded">▶ 로그인 없이 체험하기</Link>
        <Link to="/login" className="px-6 py-3 border border-line-strong bg-surface-raised rounded">로그인</Link>
      </div>
    </div>
  );
}
