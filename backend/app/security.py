"""Admin authentication: stateless HMAC-signed bearer tokens.

Students never touch admin routes; every /api/admin route (except login)
requires a valid token."""
import base64
import hashlib
import hmac
import json
import time

from fastapi import Depends, HTTPException, Request

from .config import ADMIN_PASSWORD, ADMIN_TOKEN_TTL_HOURS, ADMIN_USERNAME, SECRET_KEY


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


def check_credentials(username: str, password: str, stored_user: str, stored_pass: str) -> bool:
    ok_u = hmac.compare_digest(username.encode(), stored_user.encode())
    ok_p = hmac.compare_digest(password.encode(), stored_pass.encode())
    return ok_u and ok_p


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
