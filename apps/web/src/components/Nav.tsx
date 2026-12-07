import { CalendarDays, ChartPie, FileText, ReceiptText, Target, type LucideIcon } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../stores/auth";
import { Button } from "./ui/Button";

const LINKS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: "/app", label: "거래내역", icon: ReceiptText },
  { to: "/calendar", label: "달력", icon: CalendarDays },
  { to: "/dashboard", label: "대시보드", icon: ChartPie },
  { to: "/budget", label: "예산", icon: Target },
  { to: "/report", label: "결산", icon: FileText },
];

/** 좁은 화면: 위에는 로고·로그아웃, 메뉴는 화면 아래 탭. 넓은 화면(sm 이상): 메뉴가 위 줄에 들어간다.
 *  메뉴는 한 벌만 그리고 위치만 바꾼다. 아래 탭이 내용을 가리지 않게 App이 아래 여백을 준다. */
export function Nav() {
  const isAuthed = useAuth((s) => !!s.accessToken);
  const setAccess = useAuth((s) => s.setAccess);
  const loc = useLocation();
  const nav = useNavigate();

  if (!isAuthed) return null;

  async function logout() {
    try {
      await api.post("/auth/logout");
    } catch {
      /* ignore */
    }
    setAccess(null);
    nav("/login");
  }

  return (
    <header className="flex items-center gap-2 px-4 py-2 sm:py-3 border-b border-line bg-surface-raised">
      <span className="font-bold text-base text-label-strong shrink-0 whitespace-nowrap sm:mr-4">spendLens</span>
      <nav
        aria-label="메뉴"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface-raised pb-[env(safe-area-inset-bottom)] sm:static sm:z-auto sm:gap-1 sm:border-0 sm:pb-0"
      >
        {LINKS.map(({ to, label, icon: Icon }) => {
          const active = loc.pathname === to;
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap sm:min-h-0 sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded sm:px-3 sm:py-1.5 sm:text-sm ${
                active
                  ? "font-bold text-primary-label sm:bg-primary-surface"
                  : "text-label-alt hover:text-label-strong"
              }`}
            >
              <Icon aria-hidden="true" className="h-5 w-5 sm:h-4 sm:w-4" />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="flex-1" />
      <Button variant="text" onClick={logout} className="min-h-11 whitespace-nowrap shrink-0 sm:min-h-0">
        로그아웃
      </Button>
    </header>
  );
}
