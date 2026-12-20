import { LayoutDashboard, LogOut } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, getAdminToken } from "../lib/api";
import {
  Activity,
  FileText,
  KeyRound,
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
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              className="rounded-md border border-line p-1.5 text-ink lg:hidden"
              onClick={() => setOpen(!open)}
              aria-label="Toggle menu"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 6h18M3 12h18M3 18h18" />
              </svg>
            </button>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
              M
            </div>
            <div>
              <div className="text-sm font-semibold text-navy">MCQ Examination Platform</div>
              <div className="text-xs text-muted">Admin Console</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-muted sm:block">{username && `Signed in as ${username}`}</span>
            <button className="btn-secondary !px-3 !py-2" onClick={logout} title="Log out">
              <LogOut size={15} />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6">
        <aside
          className={`${open ? "block" : "hidden"} fixed inset-x-4 top-16 z-40 rounded-xl border border-line bg-white p-2 shadow-lg lg:static lg:block lg:w-56 lg:shrink-0 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none`}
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
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active ? "bg-blue-600 text-white" : "text-ink hover:bg-slate-100"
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
    </div>
  );
}
