"""Spike S1: apakah endpoint LLM mendukung tool-calling dan JSON mode?

Membaca LLM_BASE_URL, LLM_API_KEY, LLM_MODEL dari env (kunci tidak pernah dicetak atau disimpan).
Mencetak TOOL_CALLING dan JSON_MODE (wajib), lalu TOOL_ROUNDTRIP dan JSON_SCHEMA (tambahan).
Pakai:  cd backend && uv run python spikes/s1_llm_tools.py
Keluar 0 bila dua baris wajib PASS.
"""
import json
import os
import sys
import time

import httpx

BASE = os.environ["LLM_BASE_URL"].rstrip("/")
KEY = os.environ["LLM_API_KEY"]
MODEL = os.environ["LLM_MODEL"]

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "list_meetings",
            "description": "Daftar rapat yang terlihat oleh pengguna pada satu tanggal.",
            "parameters": {
                "type": "object",
                "properties": {"date": {"type": "string", "description": "Tanggal DD-MM-YYYY"}},
                "required": ["date"],
            },
        },
    }
]
SYSTEM = {"role": "system", "content": "Kamu asisten rapat. Jawab dalam bahasa Indonesia. Gunakan alat untuk mengambil data rapat; jangan mengarang."}
QUESTION = {"role": "user", "content": "rapat tanggal 14-12-2026?"}


def chat(**payload) -> dict:
    t0 = time.monotonic()
    r = httpx.post(
        f"{BASE}/chat/completions",
        headers={"Authorization": f"Bearer {KEY}"},
        json={"model": MODEL, "temperature": 0, "max_tokens": 2048, **payload},
        timeout=180,
    )
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}: {r.text[:300]}")
    body = r.json()
    body["_seconds"] = round(time.monotonic() - t0, 1)
    return body


def message(body: dict) -> dict:
    return body["choices"][0]["message"]


def report(name: str, ok: bool, detail: str) -> bool:
    print(f"{name}: {'PASS' if ok else 'FAIL'} ({detail})")
    return ok


def tool_calling() -> tuple[bool, dict | None]:
    try:
        body = chat(messages=[SYSTEM, QUESTION], tools=TOOLS, tool_choice="auto")
        msg = message(body)
        call = (msg.get("tool_calls") or [None])[0]
        if not call:
            return report("TOOL_CALLING", False, f"tanpa tool_calls; content={str(msg.get('content'))[:120]!r}"), None
        args = json.loads(call["function"]["arguments"])
        ok = call["function"]["name"] == "list_meetings" and any(s in args.get("date", "") for s in ("14-12-2026", "2026-12-14"))
        return report("TOOL_CALLING", ok, f"{call['function']['name']}({args}) {body['_seconds']}s"), msg if ok else None
    except Exception as e:  # noqa: BLE001 - spike: laporkan apa pun sebagai FAIL
        return report("TOOL_CALLING", False, repr(e)[:200]), None


def tool_roundtrip(assistant_msg: dict) -> bool:
    call = assistant_msg["tool_calls"][0]
    result = [{"id": 7, "title": "Sinkronisasi mingguan", "start": "2026-12-14T10:00:00+07:00"}]
    try:
        body = chat(
            messages=[SYSTEM, QUESTION, assistant_msg, {"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result)}],
            tools=TOOLS,
        )
        text = message(body).get("content") or ""
        return report("TOOL_ROUNDTRIP", "Sinkronisasi" in text, f"{body['_seconds']}s; {text[:100]!r}")
    except Exception as e:  # noqa: BLE001
        return report("TOOL_ROUNDTRIP", False, repr(e)[:200])


ASK_JSON = {"role": "user", "content": "Rapat memutuskan rilis hari Jumat dan Dimas menyiapkan catatan rilis. Balas JSON dengan kunci `ringkasan` (string) dan `keputusan` (array string)."}


def json_mode() -> bool:
    try:
        body = chat(messages=[SYSTEM, ASK_JSON], response_format={"type": "json_object"})
        data = json.loads(message(body)["content"])
        return report("JSON_MODE", isinstance(data.get("ringkasan"), str) and isinstance(data.get("keputusan"), list), f"{body['_seconds']}s; kunci={sorted(data)}")
    except Exception as e:  # noqa: BLE001
        return report("JSON_MODE", False, repr(e)[:200])


def json_schema() -> bool:
    schema = {
        "type": "object",
        "properties": {"ringkasan": {"type": "string"}, "keputusan": {"type": "array", "items": {"type": "string"}}},
        "required": ["ringkasan", "keputusan"],
        "additionalProperties": False,
    }
    try:
        body = chat(messages=[SYSTEM, ASK_JSON], response_format={"type": "json_schema", "json_schema": {"name": "rekap", "strict": True, "schema": schema}})
        data = json.loads(message(body)["content"])
        return report("JSON_SCHEMA", set(data) == {"ringkasan", "keputusan"}, f"{body['_seconds']}s")
    except Exception as e:  # noqa: BLE001
        return report("JSON_SCHEMA", False, repr(e)[:200])


if __name__ == "__main__":
    print(f"Endpoint: {BASE}  Model: {MODEL}")
    tool_ok, tool_msg = tool_calling()
    json_ok = json_mode()
    if tool_msg:
        tool_roundtrip(tool_msg)
    json_schema()
    sys.exit(0 if tool_ok and json_ok else 1)
