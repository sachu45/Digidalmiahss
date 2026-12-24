import { Lock, Scale, User, UserCog } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import ThemedPage, { LoginBanner } from "../../components/exam/ThemeBackdrop";
import { api, setAdminToken } from "../../lib/api";
import Modal from "../../components/Modal";

export default function AdminLogin() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // change credentials
  const [credOpen, setCredOpen] = useState(false);
  const [curUser, setCurUser] = useState("");
  const [curPass, setCurPass] = useState("");
  const [newUser, setNewUser] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [credError, setCredError] = useState("");
  const [credOk, setCredOk] = useState("");
  const [credBusy, setCredBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await api<{ access_token: string }>("/admin/login", {
        method: "POST",
        body: { username, password },
        token: null,
      });
      setAdminToken(res.access_token);
      navigate("/admin", { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed");
      setBusy(false);
    }
  }

  async function submitCreds() {
    setCredError("");
    setCredOk("");
    if (newPass !== confirmPass) {
      setCredError("New password and confirmation do not match.");
      return;
    }
    if (newPass.length < 6) {
      setCredError("New password must be at least 6 characters.");
      return;
    }
    setCredBusy(true);
    try {
      const res = await api<{ username: string }>("/admin/change-credentials", {
        method: "POST",
        body: {
          current_username: curUser,
          current_password: curPass,
          new_username: newUser,
          new_password: newPass,
        },
        token: null,
      });
      setCredOk(`Credentials updated. Sign in as ${res.username}.`);
      setCurPass("");
      setNewPass("");
      setConfirmPass("");
      setUsername(res.username);
    } catch (err: unknown) {
      setCredError(err instanceof Error ? err.message : "Change failed");
    } finally {
      setCredBusy(false);
    }
  }

  return (
    <ThemedPage theme="admin" corners={false}>
      <LoginBanner theme="admin" icon={<Scale size={28} aria-hidden />} title="Administrator login">
        Papers, answer keys and results
      </LoginBanner>
      <div className="px-3 pb-10">
      <div className="card anim-rise relative mx-auto -mt-14 w-full max-w-sm border-0 p-6 shadow-xl sm:-mt-16 sm:p-8">
        <form onSubmit={submit}>
          <label className="label text-xs" htmlFor="admin-user">Username</label>
          <div className="relative">
            <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="admin-user"
              className="input pl-9"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
            />
          </div>
          <label className="label mt-4 text-xs" htmlFor="admin-pass">Password</label>
          <div className="relative">
            <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="admin-pass"
              className="input pl-9"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          <button className="btn-primary mt-6 min-h-[48px] w-full text-base" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <button
          className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 text-sm font-medium text-theme hover:underline"
          onClick={() => {
            setCredOpen(true);
            setCredError("");
            setCredOk("");
            setCurUser(username);
          }}
        >
          <UserCog size={13} /> Change admin username / password
        </button>
        <p className="mt-1 text-center text-xs text-muted">Students do not use this login.</p>
      </div>
      </div>

      <Modal open={credOpen} title="Change admin username / password" onClose={() => setCredOpen(false)} width="max-w-sm">
        <div className="space-y-3">
          {credOk && (
            <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">{credOk}</div>
          )}
          <div>
            <label className="label text-xs">Current username</label>
            <input className="input" value={curUser} onChange={(e) => setCurUser(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label className="label text-xs">Current password</label>
            <input className="input" type="password" value={curPass} onChange={(e) => setCurPass(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label className="label text-xs">New username</label>
            <input className="input" value={newUser} onChange={(e) => setNewUser(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label className="label text-xs">New password (min 6 chars)</label>
            <input className="input" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} autoComplete="new-password" />
          </div>
          <div>
            <label className="label text-xs">Confirm new password</label>
            <input className="input" type="password" value={confirmPass} onChange={(e) => setConfirmPass(e.target.value)} autoComplete="new-password" />
          </div>
          {credError && <p className="text-sm text-red-600">{credError}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button className="btn-secondary" onClick={() => setCredOpen(false)} disabled={credBusy}>
              Close
            </button>
            <button className="btn-primary" onClick={submitCreds} disabled={credBusy || !curUser || !curPass || !newUser || !newPass}>
              {credBusy ? "Updating…" : "Update credentials"}
            </button>
          </div>
        </div>
      </Modal>
    </ThemedPage>
  );
}
