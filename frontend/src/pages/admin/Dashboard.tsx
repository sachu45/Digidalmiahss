import { Users, Award, FileText, Globe, ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, formatDateTime } from "../../lib/api";
import AdminLayout from "../../components/AdminLayout";

interface DashboardData {
  draft_exam_id: number | null;
  students_total: number;
  active_sessions: number;
  avg_percentage: number;
  subject_breakdown: { class_subject: string; language: string; students: number; avg_percentage: number }[];
  exams: {
    id: number;
    title: string;
    class_subject: string;
    language: string;
    shuffle_mode: string;
    status: string;
    question_count: number;
    missing_keys: number;
    published_at: string | null;
  }[];
  published_count: number;
  recent_students: {
    id: number;
    name: string;
    class_subject: string;
    language: string;
    status: string;
    percentage: number | null;
    created_at: string;
  }[];
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<DashboardData>("/admin/dashboard").then(setData).catch((e) => setError(String(e.message)));
  }, []);

  if (error)
    return (
      <AdminLayout>
        <p className="text-sm text-red-600">{error}</p>
      </AdminLayout>
    );
  if (!data)
    return (
      <AdminLayout>
        <p className="text-sm text-muted">Loading dashboard…</p>
      </AdminLayout>
    );

  const statCards = [
    { label: "Students examined", value: data.students_total, icon: <Users size={16} /> },
    { label: "Active sessions", value: data.active_sessions, icon: <ArrowUpRight size={16} /> },
    { label: "Average score", value: `${data.avg_percentage}%`, icon: <Award size={16} /> },
    { label: "Papers published", value: data.published_count, icon: <Globe size={16} /> },
  ];

  return (
    <AdminLayout>
      <h1 className="text-lg font-bold text-navy">Dashboard</h1>
      <p className="mt-1 text-sm text-muted">Overview of papers, sessions and results.</p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((c) => (
          <div key={c.label} className="card border-l-4 border-l-theme p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">{c.label}</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-theme-soft text-theme">{c.icon}</span>
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-theme-deep">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="card mt-5 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-navy">Question papers (all languages &amp; classes)</h2>
          <button className="text-xs font-medium text-theme hover:underline" onClick={() => navigate("/admin/questions")}>
            Upload new paper
          </button>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase text-muted">
                <th className="pb-2 font-medium">Paper</th>
                <th className="pb-2 font-medium">Class / Subject</th>
                <th className="pb-2 font-medium">Medium</th>
                <th className="pb-2 font-medium">Questions</th>
                <th className="pb-2 font-medium">Key</th>
                <th className="pb-2 font-medium">Published</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.exams.map((e) => (
                <tr key={e.id} className="border-b border-line/60 last:border-0">
                  <td className="max-w-[260px] truncate py-2 pr-2 text-navy" title={e.title}>
                    {e.title}
                  </td>
                  <td className="py-2 pr-2 capitalize text-ink">{e.class_subject.replace(/-/g, " ")}</td>
                  <td className="py-2 pr-2 capitalize text-ink">{e.language}</td>
                  <td className="py-2 pr-2 tabular-nums text-ink">{e.question_count}</td>
                  <td className="py-2 pr-2">
                    {e.missing_keys > 0 ? (
                      <span className="badge bg-red-50 text-red-700">{e.missing_keys} missing</span>
                    ) : (
                      <span className="badge bg-green-50 text-green-700">ok</span>
                    )}
                  </td>
                  <td className="py-2 pr-2 text-xs text-muted">{e.published_at ? formatDateTime(e.published_at) : "—"}</td>
                  <td className="py-2">
                    <span
                      className={`badge ${
                        e.status === "published" ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {e.status}
                    </span>
                  </td>
                </tr>
              ))}
              {data.exams.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-4 text-center text-xs text-muted">
                    No papers yet — upload one from the Questions page.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="text-sm font-semibold text-navy">Average score by class &amp; medium</h2>
          {data.subject_breakdown.length === 0 ? (
            <p className="mt-3 text-xs text-muted">No completed examinations yet.</p>
          ) : (
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase text-muted">
                  <th className="pb-2 font-medium">Class / Subject</th>
                  <th className="pb-2 font-medium">Medium</th>
                  <th className="pb-2 font-medium">Students</th>
                  <th className="pb-2 font-medium">Avg %</th>
                </tr>
              </thead>
              <tbody>
                {data.subject_breakdown.map((s) => (
                  <tr key={`${s.class_subject}-${s.language}`} className="border-b border-line/60 last:border-0">
                    <td className="py-2 capitalize text-navy">{s.class_subject.replace(/-/g, " ")}</td>
                    <td className="py-2 capitalize text-ink">{s.language}</td>
                    <td className="py-2 text-ink">{s.students}</td>
                    <td className="py-2 font-medium text-navy">{s.avg_percentage}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card p-4">
          <h2 className="text-sm font-semibold text-navy">Quick actions</h2>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={() => navigate("/admin/questions")}>
              <FileText size={15} /> Upload paper
            </button>
            <button className="btn-secondary" onClick={() => navigate("/admin/answer-key")}>
              Answer key
            </button>
            <button className="btn-secondary" onClick={() => navigate("/admin/results")}>
              <Users size={15} /> Student results
            </button>
            <button className="btn-secondary" onClick={() => navigate("/admin/config")}>
              Timing &amp; settings
            </button>
          </div>
        </div>
      </div>

      <div className="card mt-5 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-navy">Recent students</h2>
          <button className="text-xs font-medium text-theme hover:underline" onClick={() => navigate("/admin/results")}>
            View all
          </button>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase text-muted">
                <th className="pb-2 font-medium">Name</th>
                <th className="pb-2 font-medium">Paper</th>
                <th className="pb-2 font-medium">Date</th>
                <th className="pb-2 font-medium">Status</th>
                <th className="pb-2 font-medium">Score</th>
              </tr>
            </thead>
            <tbody>
              {data.recent_students.map((s) => (
                <tr key={s.id} className="border-b border-line/60 last:border-0">
                  <td className="py-2 text-navy">{s.name}</td>
                  <td className="py-2 text-xs capitalize text-ink">
                    {s.class_subject.replace(/-/g, " ")} · {s.language}
                  </td>
                  <td className="py-2 text-ink">{formatDateTime(s.created_at)}</td>
                  <td className="py-2">
                    <span
                      className={`badge ${
                        s.status === "submitted" ? "bg-green-50 text-green-700" : "bg-theme-soft text-theme"
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="py-2 font-medium text-navy">{s.percentage !== null ? `${s.percentage}%` : "—"}</td>
                </tr>
              ))}
              {data.recent_students.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-xs text-muted">
                    No students yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AdminLayout>
  );
}
