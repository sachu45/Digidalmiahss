// Backend base URL. Local dev: empty -> same-origin /api with the Vite proxy.
// Deployed: set VITE_API_URL to the hosted API origin (e.g. https://digidalmia-mcq-api.onrender.com).
const RAW_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");
const API = `${RAW_BASE}/api`;

/** Full URL for browser navigation (`/api/...` paths, e.g. PDF downloads). */
export function apiUrl(path: string): string {
  return `${RAW_BASE}${path}`;
}

export function getAdminToken(): string | null {
  return localStorage.getItem("mcq_admin_token");
}

export function setAdminToken(token: string | null) {
  if (token) localStorage.setItem("mcq_admin_token", token);
  else localStorage.removeItem("mcq_admin_token");
}

export function getSessionToken(): string | null {
  return localStorage.getItem("mcq_session_token");
}

export function setSessionToken(token: string | null) {
  if (token) localStorage.setItem("mcq_session_token", token);
  else localStorage.removeItem("mcq_session_token");
}

export async function api<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const token = options.token === undefined ? getAdminToken() : options.token;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const resp = await fetch(`${API}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (!resp.ok) {
    let detail = `Request failed (${resp.status})`;
    try {
      const data = await resp.json();
      if (typeof data.detail === "string") detail = data.detail;
      else if (Array.isArray(data.detail)) detail = data.detail.map((d: any) => `${(d.loc || []).join(".")}: ${d.msg}`).join("; ");
      else detail = JSON.stringify(data);
    } catch {
      /* keep default */
    }
    throw new Error(detail);
  }
  return resp.json();
}

export async function uploadFile<T = any>(path: string, file: File, query = ""): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  const resp = await fetch(`${API}${path}${query}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${getAdminToken() ?? ""}` },
    body: form,
  });
  if (!resp.ok) {
    let detail = "Upload failed";
    try {
      const data = await resp.json();
      detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail ?? data);
    } catch {
      /* noop */
    }
    throw new Error(detail);
  }
  return resp.json();
}

export function formatDuration(seconds: number): string {
  const m = Math.floor(Math.max(0, seconds) / 60);
  const s = Math.max(0, seconds) % 60;
  return `${m}m ${s}s`;
}

export function formatClock(seconds: number): string {
  const m = Math.floor(Math.max(0, seconds) / 60);
  const s = Math.max(0, seconds) % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const DIFFICULTY_COLORS: Record<string, string> = {
  easy: "bg-green-50 text-green-700 border border-green-200",
  medium: "bg-amber-50 text-amber-700 border border-amber-200",
  hard: "bg-red-50 text-red-700 border border-red-200",
};
