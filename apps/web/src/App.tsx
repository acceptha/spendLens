import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { LandingPage } from "./routes";
import { LoginPage } from "./routes/login";
import { SignupPage } from "./routes/signup";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Nav } from "./components/Nav";
import { refreshAccessToken } from "./lib/api";
import { useAuth } from "./stores/auth";

// 무거운/비초기 라우트는 지연 로딩 — 특히 대시보드의 Tremor+recharts를 별도 청크로 분리해
// 랜딩/로그인 초기 번들을 가볍게 유지한다.
const GuestPage = lazy(() =>
  import("./routes/guest").then((m) => ({ default: m.GuestPage })),
);
const AppPage = lazy(() =>
  import("./routes/app").then((m) => ({ default: m.AppPage })),
);
const CalendarPage = lazy(() =>
  import("./routes/calendar").then((m) => ({ default: m.CalendarPage })),
);
const DashboardPage = lazy(() =>
  import("./routes/dashboard").then((m) => ({ default: m.DashboardPage })),
);
const BudgetPage = lazy(() =>
  import("./routes/budget").then((m) => ({ default: m.BudgetPage })),
);
const ReportPage = lazy(() =>
  import("./routes/report").then((m) => ({ default: m.ReportPage })),
);

export function App() {
  const setAuthReady = useAuth((s) => s.setAuthReady);
  const isAuthed = useAuth((s) => !!s.accessToken);

  // 부팅 시 refresh 쿠키로 access token을 선제 재수화. 성공/실패와 무관하게
  // authReady=true로 만들어 ProtectedRoute가 그제서야 인증을 판정하게 한다.
  useEffect(() => {
    refreshAccessToken().finally(() => setAuthReady(true));
  }, [setAuthReady]);

  return (
    <BrowserRouter>
      <Nav />
      {/* 좁은 화면에서는 메뉴가 화면 아래 탭으로 붙는다 — 내용이 가려지지 않게 그만큼 띄운다. */}
      <div className={isAuthed ? "pb-20 sm:pb-0" : undefined}>
      <Suspense fallback={<div className="p-8 text-label-alt text-sm">로딩…</div>}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/guest" element={<GuestPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/app" element={<ProtectedRoute><AppPage /></ProtectedRoute>} />
          <Route path="/calendar" element={<ProtectedRoute><CalendarPage /></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
          <Route path="/budget" element={<ProtectedRoute><BudgetPage /></ProtectedRoute>} />
          <Route path="/report" element={<ProtectedRoute><ReportPage /></ProtectedRoute>} />
        </Routes>
      </Suspense>
      </div>
    </BrowserRouter>
  );
}
