import { Activity, Bot, RefreshCw, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import AdminLayout from "../../components/AdminLayout";
import { api, formatDateTime } from "../../lib/api";
import type { AiStatus, AiUsageData } from "../../lib/types";

export default function AIUsage() {
  const [usage, setUsage] = useState<AiUsageData | null>(null);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setBusy(true);
    setError("");
    try {
      const [u, s] = await Promise.all([
        api<AiUsageData>("/admin/ai/usage"),
        api<AiStatus>("/admin/ai/status"),
      ]);
      setUsage(u);
      setStatus(s);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const pct =
    usage && usage.budget_limit > 0 ? Math.min(100, (usage.estimated_spend / usage.budget_limit) * 100) : 0;

  return (
    <AdminLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-navy">AI Usage &amp; Budget Monitoring</h1>
          <p className="text-sm text-muted">Ollama-backed inference tracking with a hard $5 spend limit.</p>
        </div>
        <button className="btn-secondary !px-3 !py-2" onClick={load} disabled={busy}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {usage && (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted">AI service</span>
                <Activity size={15} className="text-muted" />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    status?.reachable ? "bg-green-500" : "bg-slate-300"
                  }`}
                />
                <span className="text-lg font-bold text-navy">{status?.reachable ? "Connected" : "Offline"}</span>
              </div>
              <div className="mt-1 text-[11px] leading-relaxed text-muted">
                {status?.base_url} · model {status?.model}
              </div>
            </div>
            <div className="card p-4">
              <span className="text-xs font-medium text-muted">Total AI calls</span>
              <div className="mt-2 text-2xl font-bold text-navy">{usage.total_calls}</div>
              <div className="text-[11px] text-muted">{usage.total_tokens.toLocaleString()} tokens</div>
            </div>
            <div className="card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted">Estimated spend</span>
                <Bot size={15} className="text-muted" />
              </div>
              <div className="mt-2 text-2xl font-bold text-navy">${usage.estimated_spend.toFixed(4)}</div>
              <div className="text-[11px] text-muted">
                {usage.paid_provider ? "remote provider" : "local Ollama inference"}
              </div>
            </div>
            <div className="card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted">Remaining budget</span>
                <ShieldAlert size={15} className={usage.budget_exceeded ? "text-red-600" : "text-green-600"} />
              </div>
              <div className="mt-2 text-2xl font-bold text-navy">
                ${usage.remaining_budget.toFixed(2)}
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100">
                <div
                  className={`h-1.5 rounded-full ${pct > 90 ? "bg-red-500" : "bg-blue-600"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-1 text-[11px] text-muted">of ${usage.budget_limit.toFixed(2)} hard limit</div>
            </div>
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <div className="card p-4">
              <h2 className="text-sm font-semibold text-navy">Calls by purpose</h2>
              {usage.by_purpose.length === 0 ? (
                <p className="mt-2 text-xs text-muted">
                  No AI calls made yet. AI assists with difficulty classification; extraction and scoring
                  run locally for free.
                </p>
              ) : (
                <table className="mt-3 w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs uppercase text-muted">
                      <th className="pb-2 font-medium">Purpose</th>
                      <th className="pb-2 font-medium">Calls</th>
                      <th className="pb-2 font-medium">Tokens</th>
                      <th className="pb-2 font-medium">Est. cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.by_purpose.map((p) => (
                      <tr key={p.purpose} className="border-b border-line/60 last:border-0">
                        <td className="py-2 text-navy">{p.purpose}</td>
                        <td className="py-2 text-ink">{p.calls}</td>
                        <td className="py-2 tabular-nums text-ink">{p.tokens.toLocaleString()}</td>
                        <td className="py-2 tabular-nums text-ink">${p.cost.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="card p-4">
              <h2 className="text-sm font-semibold text-navy">Status summary</h2>
              <ul className="mt-3 space-y-2 text-sm text-ink">
                <li className="flex justify-between border-b border-line/60 pb-2">
                  <span className="text-muted">Successful calls</span>
                  <b className="text-navy">{usage.by_status["ok"] ?? 0}</b>
                </li>
                <li className="flex justify-between border-b border-line/60 pb-2">
                  <span className="text-muted">Failed calls</span>
                  <b className="text-navy">{usage.by_status["error"] ?? 0}</b>
                </li>
                <li className="flex justify-between border-b border-line/60 pb-2">
                  <span className="text-muted">Blocked by budget</span>
                  <b className="text-navy">{usage.by_status["blocked"] ?? 0}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-muted">AI enabled</span>
                  <b className={usage.enabled ? "text-green-700" : "text-red-600"}>
                    {usage.enabled ? "Yes" : "No"}
                  </b>
                </li>
              </ul>
            </div>
          </div>

          <div className="card mt-5 p-4">
            <h2 className="text-sm font-semibold text-navy">Recent AI call log</h2>
            <div className="mt-3 max-h-80 overflow-y-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b border-line text-[10px] uppercase text-muted">
                    <th className="py-2 font-medium">Time</th>
                    <th className="py-2 font-medium">Purpose</th>
                    <th className="py-2 font-medium">Model</th>
                    <th className="py-2 font-medium">P / C tokens</th>
                    <th className="py-2 font-medium">Cost</th>
                    <th className="py-2 font-medium">Status</th>
                    <th className="py-2 font-medium">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.logs.map((l) => (
                    <tr key={l.id} className="border-b border-line/60 last:border-0">
                      <td className="py-1.5 pr-2 whitespace-nowrap text-muted">{formatDateTime(l.created_at)}</td>
                      <td className="py-1.5 pr-2 text-navy">{l.purpose}</td>
                      <td className="py-1.5 pr-2 text-muted">{l.model}</td>
                      <td className="py-1.5 pr-2 tabular-nums text-ink">
                        {l.prompt_tokens} / {l.completion_tokens}
                      </td>
                      <td className="py-1.5 pr-2 tabular-nums">${l.estimated_cost.toFixed(4)}</td>
                      <td className="py-1.5 pr-2">
                        <span
                          className={`badge ${
                            l.status === "ok"
                              ? "bg-green-50 text-green-700"
                              : l.status === "blocked"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-red-50 text-red-700"
                          }`}
                        >
                          {l.status}
                        </span>
                      </td>
                      <td className="max-w-[220px] truncate py-1.5 text-muted" title={l.detail}>
                        {l.detail || "—"}
                      </td>
                    </tr>
                  ))}
                  {usage.logs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-4 text-center text-muted">
                        No AI calls logged yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </AdminLayout>
  );
}
