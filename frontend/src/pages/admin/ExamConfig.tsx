import { Save, Settings as SettingsIcon } from "lucide-react";
import { useEffect, useState } from "react";
import AdminLayout from "../../components/AdminLayout";
import { api } from "../../lib/api";

interface ConfigValues {
  duration_default: string;  marks_per_question: string;
  ai_budget_limit: string;
  ai_enabled: string;
  ollama_base_url: string;
  ollama_model: string;
  input_cost_per_1k: string;
  output_cost_per_1k: string;
  infra_cost_per_1k: string;
}

export default function ExamConfig() {
  const [values, setValues] = useState<ConfigValues | null>(null);
  const [effective, setEffective] = useState<any>(null);
  const [apiKeySet, setApiKeySet] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ values: Record<string, string>; effective: any; api_key_set?: boolean }>("/admin/config")
      .then((res) => {
        setValues(res.values as unknown as ConfigValues);
        setEffective(res.effective);
        setApiKeySet(!!res.api_key_set);
      })
      .catch((e) => setMessage({ kind: "err", text: e.message }));
  }, []);

  function setField(key: keyof ConfigValues, value: string) {
    setValues((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function save() {
    if (!values) return;
    setBusy(true);
    setMessage(null);
    try {
      await api("/admin/config", {
        method: "PUT",
        body: {
          duration_default: Number(values.duration_default),
          marks_per_question: Number(values.marks_per_question),
          ai_budget_limit: Number(values.ai_budget_limit),
          ai_enabled: values.ai_enabled === "true",
          ollama_base_url: values.ollama_base_url,
          ollama_model: values.ollama_model,
          ollama_api_key:
            apiKeyInput && apiKeyInput !== "" ? apiKeyInput : apiKeySet ? "(keep current)" : "",
          input_cost_per_1k: Number(values.input_cost_per_1k),
          output_cost_per_1k: Number(values.output_cost_per_1k),
          infra_cost_per_1k: Number(values.infra_cost_per_1k),
        },
      });
      setMessage({
        kind: "ok",
        text: apiKeyInput ? "Configuration saved, API key stored (write-only, never shown again)." : "Configuration saved.",
      });
      setApiKeyInput("");
      const fresh = await api<{ api_key_set: boolean }>("/admin/config");
      setApiKeySet(!!fresh.api_key_set);
    } catch (e: any) {
      setMessage({ kind: "err", text: e.message });
    } finally {
      setBusy(false);
    }
  }

  if (!values)
    return (
      <AdminLayout>
        <p className="text-sm text-muted">Loading configuration…</p>
      </AdminLayout>
    );

  return (
    <AdminLayout>
      <h1 className="flex items-center gap-2 text-lg font-bold text-navy">
        <SettingsIcon size={18} /> Examination Configuration
      </h1>
      <p className="text-sm text-muted">Timer, marking, AI provider and budget settings for the platform.</p>

      {message && (
        <div
          className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
            message.kind === "ok"
              ? "border-green-200 bg-green-50 text-green-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {/* timing */}
        <div className="card p-4">
          <h2 className="text-sm font-semibold text-navy">Default examination timing (minutes)</h2>
          <p className="mt-1 text-xs text-muted">
            Used by every paper that has no specific timer set. Set a paper-specific timer on the
            Questions page after uploading it — the countdown starts when the student clicks Confirm.
          </p>
          <div className="mt-3">
            <label className="label text-xs">Default timer (minutes)</label>
            <input
              className="input !w-40"
              type="number"
              min="1"
              max="600"
              value={values.duration_default}
              onChange={(e) => setField("duration_default", e.target.value)}
            />
          </div>
          <div className="mt-3">
            <label className="label text-xs">Marks per question</label>
            <input
              className="input !w-32"
              type="number"
              step="0.25"
              min="0.25"
              value={values.marks_per_question}
              onChange={(e) => setField("marks_per_question", e.target.value)}
            />
          </div>
        </div>

        {/* AI */}
        <div className="card p-4">
          <h2 className="text-sm font-semibold text-navy">AI (Ollama) configuration</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            All AI requests run through the backend (never the browser). Paste your
            <b> Ollama API key</b> (from ollama.com → Settings → API keys) and the engine will
            automatically use Ollama Cloud whenever a paper is hard to parse. Empty other fields
            fall back to environment variables.
          </p>
          <div className="mt-3 space-y-3">
            <div>
              <label className="label text-xs">
                Ollama API key {apiKeySet ? <span className="ml-1 text-green-600">(saved — leave blank to keep)</span> : <span className="ml-1 text-amber-600">(not set)</span>}
              </label>
              <input
                className="input"
                type="password"
                value={apiKeyInput}
                placeholder={apiKeySet ? "•••••••• (stored securely)" : "sk-… from ollama.com/settings/keys"}
                autoComplete="off"
                onChange={(e) => setApiKeyInput(e.target.value)}
              />
              <p className="mt-1 text-[11px] text-muted">
                With a key set, target becomes <code className="rounded bg-slate-100 px-1">https://ollama.com/api</code> and
                model defaults to <code className="rounded bg-slate-100 px-1">gemma4:31b</code> unless overridden below.
                Spend is logged and hard-capped by the budget below.
              </p>
            </div>
            <div>
              <label className="label text-xs">Ollama base URL</label>
              <input
                className="input"
                value={values.ollama_base_url}
                placeholder={String(effective?.base_url ?? "http://localhost:11434")}
                onChange={(e) => setField("ollama_base_url", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label text-xs">Text model</label>
                <input
                  className="input"
                  value={values.ollama_model}
                  placeholder={String(effective?.model ?? "llama3.2")}
                  onChange={(e) => setField("ollama_model", e.target.value)}
                />
              </div>
              <div>
                <label className="label text-xs">AI enabled</label>
                <select className="select" value={values.ai_enabled} onChange={(e) => setField("ai_enabled", e.target.value)}>
                  <option value="true">Enabled</option>
                  <option value="false">Disabled</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label text-xs">AI hard budget limit (USD) — paid providers are blocked beyond this</label>
              <input
                className="input !w-40"
                type="number"
                step="0.5"
                min="0"
                value={values.ai_budget_limit}
                onChange={(e) => setField("ai_budget_limit", e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* cost rates */}
        <div className="card p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold text-navy">Cost estimation rates (USD per 1k tokens)</h2>
          <p className="mt-1 text-xs text-muted">
            Used for usage tracking and budget enforcement. Local inference can have an infra rate
            (hosting/power) — do not assume zero hosting cost.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="label text-xs">Input rate</label>
              <input
                className="input"
                type="number"
                step="0.0001"
                min="0"
                value={values.input_cost_per_1k}
                onChange={(e) => setField("input_cost_per_1k", e.target.value)}
              />
            </div>
            <div>
              <label className="label text-xs">Output rate</label>
              <input
                className="input"
                type="number"
                step="0.0001"
                min="0"
                value={values.output_cost_per_1k}
                onChange={(e) => setField("output_cost_per_1k", e.target.value)}
              />
            </div>
            <div>
              <label className="label text-xs">Infra rate (all tokens)</label>
              <input
                className="input"
                type="number"
                step="0.0001"
                min="0"
                value={values.infra_cost_per_1k}
                onChange={(e) => setField("infra_cost_per_1k", e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 flex justify-end">
        <button className="btn-primary" onClick={save} disabled={busy}>
          <Save size={15} /> {busy ? "Saving…" : "Save configuration"}
        </button>
      </div>
    </AdminLayout>
  );
}


