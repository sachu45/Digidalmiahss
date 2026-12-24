import { LayoutDashboard, LogOut } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import ThemedPage from "./exam/ThemeBackdrop";
import { api, getAdminToken } from "../lib/api";
import {
  Activity,
  FileText,
  KeyRound,
  Scale,
  Settings,
  Users,
} from "lucide-react";

const NAV = [
  { to: "/admin", label: "Dashboard", icon: <LayoutDashboard size={16} />, exact: true },
  { to: "/admin/questions", label: "Questions", icon: <FileText size={16} /> },
  { to: "/admin/answer-key", label: "Answer Key", icon: <KeyRound size={16} /> },
  { to: "/admin/results", label: "Student Results", icon: <Users size={16} /> },
  { to: "/admin/ai", label: "AI Usage", icon: <Activity size={16} /> },
  { to: "/admin/config", label: "Examination Config", icon: <Settings size={16} /> },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState<string>("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (!getAdminToken()) {
        navigate("/admin/login", { replace: true });
        return;
      }
      try {
        const me = await api<{ username: string }>("/admin/me");
        if (!cancelled) setUsername(me.username);
      } catch {
        navigate("/admin/login", { replace: true });
      }
    }
    check();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  function logout() {
    localStorage.removeItem("mcq_admin_token");
    navigate("/admin/login", { replace: true });
  }

  const isActive = (to: string, exact?: boolean) =>
    exact ? location.pathname === to : location.pathname.startsWith(to);

  return (
    <ThemedPage theme="admin">
      <header className="sticky top-0 z-30 border-b-4 border-theme-mark bg-theme-deep text-white print-hide">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/30 lg:hidden"
              onClick={() => setOpen(!open)}
              aria-label="Toggle menu"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 6h18M3 12h18M3 18h18" />
              </svg>
            </button>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-theme text-white ring-1 ring-white/25">
              <Scale size={18} aria-hidden />
            </div>
            <div>
              <div className="text-sm font-semibold">MCQ Examination Platform</div>
              <div className="text-xs text-white/75">Admin Console</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-white/80 sm:block">{username && `Signed in as ${username}`}</span>
            <button className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-medium text-white hover:bg-white/10" onClick={logout} title="Log out">
              <LogOut size={15} />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6">
        <aside
          className={`${open ? "block" : "hidden"} fixed inset-x-4 top-[4.75rem] z-40 rounded-xl border border-line bg-white p-2 shadow-lg lg:block lg:w-56 lg:shrink-0 lg:sticky lg:top-24 lg:self-start lg:shadow-card`}
        >
          <nav className="space-y-1">
            {NAV.map((item) => {
              const active = isActive(item.to, item.exact);
              return (
                <button
                  key={item.to}
                  onClick={() => {
                    navigate(item.to);
                    setOpen(false);
                  }}
                  className={`flex w-full min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active ? "bg-theme text-white" : "text-ink hover:bg-theme-soft"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </ThemedPage>
  );
}
