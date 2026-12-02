"""Server-only JSON completion client."""

import json
import os

import requests

from http_retry import request_with_retries


class LlmError(Exception):
    def __init__(self, message, status_code=502):
        super().__init__(message)
        self.status_code = status_code


def complete_json(system, user):
    key = os.environ.get("LLM_API_KEY", "").strip()
    if not key:
        raise LlmError("LLM is not configured", 503)

    base = os.environ.get("LLM_API_BASE", "https://litellm.blockfinlab.xyz").rstrip("/")
    try:
        resp = request_with_retries(
            "POST",
            f"{base}/v1/chat/completions",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "model": os.environ.get("LLM_MODEL", "gpt-5.4-fiit"),
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
            },
            timeout=(5, 60),
            idempotent=False,
            max_attempts=1,  # completions may be billed even if the response is lost
            allow_redirects=False,
        )
    except requests.RequestException:
        raise LlmError("LLM provider is unavailable") from None
    if not 200 <= resp.status_code < 300:
        raise LlmError("LLM provider request failed")

    try:
        result = json.loads(resp.json()["choices"][0]["message"]["content"])
        if not isinstance(result, dict):
            raise ValueError("expected a JSON object")
    except (ValueError, KeyError, IndexError, TypeError):
        raise LlmError("LLM provider returned an invalid response") from None
    return result
