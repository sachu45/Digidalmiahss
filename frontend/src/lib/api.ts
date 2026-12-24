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

/** `status` is 0 when the server could not be reached at all. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
  /** Worth sending the same request again later? */
  get temporary() {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

export const OFFLINE_MESSAGE = "Could not reach the server. Check your internet connection and try again.";

function describe(status: number, body: string): string {
  try {
    const { detail } = JSON.parse(body);
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) return detail.map((d) => `${(d.loc || []).join(".")}: ${d.msg}`).join("; ");
  } catch {
    /* not JSON: an error page from the hosting platform */
  }
  if (status === 413) return "This file is too large for the server.";
  if (status === 504) return "The server took too long to answer. Please try again.";
  return `Request failed (${status})`;
}

export async function api<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null; timeoutMs?: number } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const token = options.token === undefined ? getAdminToken() : options.token;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  // A phone that loses signal can leave a request hanging for minutes.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? 30_000);
  try {
    const resp = await fetch(`${API}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: abort.signal,
    });
    const text = await resp.text();
    if (!resp.ok) throw new ApiError(describe(resp.status, text), resp.status);
    return JSON.parse(text);
  } catch (err) {
    throw err instanceof ApiError ? err : new ApiError(OFFLINE_MESSAGE, 0);
  } finally {
    clearTimeout(timer);
  }
}

/** Upload with progress: `onProgress` gets 0–1 while the file is being sent. */
export function uploadFile<T = any>(
  path: string,
  file: File,
  query = "",
  onProgress?: (fraction: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API}${path}${query}`);
    xhr.setRequestHeader("Authorization", `Bearer ${getAdminToken() ?? ""}`);
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.upload.onload = () => onProgress?.(1);
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new ApiError(describe(xhr.status, xhr.responseText), xhr.status));
        return;
      }
      try {
        resolve(JSON.parse(xhr.responseText));
      } catch {
        reject(new ApiError("The server sent an unreadable reply. Reload the page to see what was saved.", 502));
      }
    };
    xhr.onerror = xhr.ontimeout = () => reject(new ApiError(OFFLINE_MESSAGE, 0));
    xhr.send(form);
  });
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
