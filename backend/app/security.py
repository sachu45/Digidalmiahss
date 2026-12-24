"""Admin authentication: stateless HMAC-signed bearer tokens.

Students never touch admin routes; every /api/admin route (except login)
requires a valid token."""
import base64
import hashlib
import hmac
import json
import secrets
import time

from fastapi import Depends, HTTPException, Request

from .config import ADMIN_TOKEN_TTL_HOURS, SECRET_KEY

_PBKDF2_ROUNDS = 200_000
_MAX_FAILURES, _FAILURE_WINDOW = 10, 600  # per client address, per instance
_failures: dict[str, list[float]] = {}


def _sign(data: bytes) -> str:
    return hmac.new(SECRET_KEY.encode(), data, hashlib.sha256).hexdigest()


def create_admin_token(username: str) -> str:
    payload = json.dumps(
        {"u": username, "exp": time.time() + ADMIN_TOKEN_TTL_HOURS * 3600}
    ).encode()
    body = base64.urlsafe_b64encode(payload).decode().rstrip("=")
    return f"{body}.{_sign(body.encode())}"


def verify_admin_token(token: str) -> str | None:
    try:
        body, sig = token.rsplit(".", 1)
        if not hmac.compare_digest(sig, _sign(body.encode())):
            return None
        pad = "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(body + pad))
        if payload.get("exp", 0) < time.time():
            return None
        return payload.get("u")
    except Exception:
        return None


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), _PBKDF2_ROUNDS).hex()
    return f"pbkdf2${_PBKDF2_ROUNDS}${salt}${digest}"


def _password_matches(password: str, stored: str) -> bool:
    if stored.startswith("pbkdf2$"):
        try:
            _, rounds, salt, digest = stored.split("$")
            actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds)).hex()
        except ValueError:
            return False
        return hmac.compare_digest(actual, digest)
    return hmac.compare_digest(password.encode(), stored.encode())  # env var, or saved before hashing


def check_credentials(username: str, password: str, stored_user: str, stored_pass: str) -> bool:
    if not stored_user or not stored_pass:
        return False
    ok_u = hmac.compare_digest(username.encode(), stored_user.encode())
    return _password_matches(password, stored_pass) and ok_u


def _client(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else "?")


def guard_login(request: Request) -> None:
    """Slow password guessing down: 10 failures per address in 10 minutes."""
    now, key = time.time(), _client(request)
    recent = [t for t in _failures.get(key, []) if now - t < _FAILURE_WINDOW]
    if len(recent) >= _MAX_FAILURES:
        raise HTTPException(status_code=429, detail="Too many failed attempts. Please wait 10 minutes and try again.")
    if len(_failures) > 5000:
        _failures.clear()
    _failures[key] = recent


def record_login(request: Request, ok: bool) -> None:
    key = _client(request)
    if ok:
        _failures.pop(key, None)
    else:
        _failures.setdefault(key, []).append(time.time())


def require_admin(request: Request) -> str:
    auth = request.headers.get("Authorization", "")
    token = ""
    if auth.startswith("Bearer "):
        token = auth.removeprefix("Bearer ").strip()
    if not token:
        # fallback for browser downloads (link clicks cannot send headers)
        token = request.query_params.get("token", "")
    username = verify_admin_token(token)
    if not username:
        raise HTTPException(status_code=401, detail="Session expired. Please log in again.")
    return username


AdminUser = Depends(require_admin)
