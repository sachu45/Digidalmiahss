"""Modular Ollama client. All AI requests go through the backend, are logged
for budget tracking, and never run without explicit purpose. Deterministic
scoring never calls this module — AI is assistive only (extraction assist,
difficulty classification, topics)."""
import json
import re

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import settings as app_settings
from ..config import (
    AI_BUDGET_LIMIT_USD,
    INFRA_COST_PER_1K,
    OLLAMA_API_KEY,
    OLLAMA_BASE_URL,
    OLLAMA_MODEL,
    OLLAMA_TIMEOUT_SECONDS,
    OLLAMA_VISION_MODEL,
)
from ..models import AIUsageLog

LOCAL_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "::1"}


def effective_config(db: Session) -> dict:
    base_url = (app_settings.get_setting(db, "ollama_base_url") or OLLAMA_BASE_URL).rstrip("/")
    api_key = app_settings.get_setting(db, "ollama_api_key") or OLLAMA_API_KEY
    model = app_settings.get_setting(db, "ollama_model") or OLLAMA_MODEL
    if api_key and OLLAMA_BASE_URL == base_url and not app_settings.get_setting(db, "ollama_base_url"):
        base_url = "https://ollama.com"  # cloud API default when a key is provided
        model = model if app_settings.get_setting(db, "ollama_model") or OLLAMA_MODEL != "llama3.2" else "gemma4:31b"
    paid = not any(h in base_url for h in LOCAL_HOSTS) or bool(api_key)
    return {
        "base_url": base_url,
        "api_base_url": f"{base_url.rstrip('/')}/api",
        "model": model,
        "vision_model": OLLAMA_VISION_MODEL,
        "api_key": api_key,
        "api_key_set": bool(api_key),
        "paid": paid,
        "timeout": OLLAMA_TIMEOUT_SECONDS,
        "enabled": app_settings.get_bool(db, "ai_enabled", True),
        "budget_limit": app_settings.get_float(db, "ai_budget_limit", AI_BUDGET_LIMIT_USD),
        "input_rate": app_settings.get_float(db, "input_cost_per_1k", 0.001),
        "output_rate": app_settings.get_float(db, "output_cost_per_1k", 0.003),
        "infra_rate": app_settings.get_float(db, "infra_cost_per_1k", INFRA_COST_PER_1K),
    }


def current_spend(db: Session) -> float:
    total = db.query(func.sum(AIUsageLog.estimated_cost)).scalar()
    return float(total or 0.0)


def estimate_cost(cfg: dict, prompt_tokens: int, completion_tokens: int) -> float:
    cost = (
        prompt_tokens / 1000.0 * cfg["input_rate"]
        + completion_tokens / 1000.0 * cfg["output_rate"]
        + (prompt_tokens + completion_tokens) / 1000.0 * cfg["infra_rate"]
    )
    return round(cost, 6)


def _log(db: Session, **kw) -> None:
    db.add(AIUsageLog(**kw))
    db.commit()


async def generate(
    db: Session,
    purpose: str,
    prompt: str,
    *,
    system: str = "",
    json_mode: bool = False,
    images: list[str] | None = None,
) -> dict:
    """Single inference call. Returns {"ok": bool, "text": str, "error": str}."""
    cfg = effective_config(db)
    if not cfg["enabled"]:
        return {"ok": False, "text": "", "error": "AI is disabled in examination configuration."}

    spend = current_spend(db)
    if cfg["paid"] and spend >= cfg["budget_limit"]:
        _log(
            db,
            purpose=purpose,
            model=cfg["model"],
            base_url=cfg["base_url"],
            status="blocked",
            detail=f"Estimated spend ${spend:.4f} reached the ${cfg['budget_limit']:.2f} paid-API limit.",
        )
        return {
            "ok": False,
            "text": "",
            "error": f"AI budget limit of ${cfg['budget_limit']:.2f} reached. AI call blocked.",
        }

    messages = []
    if system:
        messages.append({"role": "system", "content": system})
    msg = {"role": "user", "content": prompt}
    if images:
        msg["images"] = images
    messages.append(msg)

    headers = {"Content-Type": "application/json"}
    if cfg["api_key"]:
        headers["Authorization"] = f"Bearer {cfg['api_key']}"

    payload = {
        "model": cfg["model"],
        "messages": messages,
        "stream": False,
        "options": {"temperature": 0.2, "num_predict": 2048},
    }
    if json_mode:
        payload["format"] = "json"

    try:
        async with httpx.AsyncClient(timeout=cfg["timeout"]) as client:
            resp = await client.post(f"{cfg['base_url']}/api/chat", json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:  # graceful failure — never break the exam flow
        _log(
            db,
            purpose=purpose,
            model=cfg["model"],
            base_url=cfg["base_url"],
            status="error",
            detail=str(exc)[:500],
        )
        return {"ok": False, "text": "", "error": "AI service unavailable. Continuing with built-in processing."}

    text = (data.get("message") or {}).get("content", "")
    p_tok = int(data.get("prompt_eval_count") or 0)
    c_tok = int(data.get("eval_count") or 0)
    cost = estimate_cost(cfg, p_tok, c_tok)
    _log(
        db,
        purpose=purpose,
        model=cfg["model"],
        base_url=cfg["base_url"],
        prompt_tokens=p_tok,
        completion_tokens=c_tok,
        total_tokens=p_tok + c_tok,
        estimated_cost=cost,
        status="ok",
        detail="",
    )
    return {"ok": True, "text": text, "error": ""}


def parse_json_loose(text: str) -> dict | None:
    """Extract the first JSON object from a model response."""
    if not text:
        return None
    m = re.search(r"\{[\s\S]*\}", text)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
