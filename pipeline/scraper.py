"""Polite Bronze snapshot fetcher + strict Gemini extraction with retry/backoff & LLM repair.

- Retries transient Gemini 503/429/UNAVAILABLE spikes at least 2 times with backoff (2s -> 5s).
- Passes Pydantic `response_schema` directly to Gemini.
- Code-first coercion handles known quirks ('2 D / 1 N', 'solo/friends', bare JSON lists).
- Only if code cannot cleanly coerce a tricky trip item does it invoke targeted LLM repair.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import time
from typing import Any

import duckdb
import httpx
from bs4 import BeautifulSoup

from .alerts import emit_warning
from .config import (
    GEMINI_API_KEY,
    GEMINI_FALLBACK_MODELS,
    GEMINI_MODEL,
    HTTP_TIMEOUT,
    HTTP_USER_AGENT,
    RAW_DIR,
    STARTER_OPERATORS,
)
from .db import finish_run, start_run, utc_now
from .schemas import ExtractedTrip, ExtractedTripsPayload, coerce_extracted_trip

TRANSIENT_MARKERS = ("503", "429", "404", "UNAVAILABLE", "RESOURCE_EXHAUSTED", "DEADLINE_EXCEEDED", "timed out")
RETRY_BACKOFF_SECONDS = (2.0, 5.0)  # 2 retries per model with increasing backoff


def _extract_clean_text(html: str, max_chars: int = 12000) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "footer"]):
        tag.decompose()
    text = " ".join(soup.get_text(" ", strip=True).split())
    return text[:max_chars]


def _call_gemini_structured(
    client: Any,
    prompt: str,
    schema: type[Any],
    label: str,
) -> tuple[Any | None, str | None]:
    """Call Gemini with strict response_schema, 2 retries + backoff per model, and fallback chain."""
    models_to_try = list(dict.fromkeys([GEMINI_MODEL, *GEMINI_FALLBACK_MODELS]))
    last_err: Exception | None = None

    for model_name in models_to_try:
        max_attempts = 1 + len(RETRY_BACKOFF_SECONDS)
        for attempt in range(max_attempts):
            try:
                res = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config={
                        "response_mime_type": "application/json",
                        "response_schema": schema,
                    },
                )
                return res.text or "{}", model_name
            except Exception as exc:
                last_err = exc
                err_str = str(exc)
                is_transient = any(tok in err_str for tok in TRANSIENT_MARKERS)
                if not is_transient:
                    emit_warning(f"gemini:{label}", f"Non-transient error on {model_name}: {exc}")
                    return None, None
                if attempt < len(RETRY_BACKOFF_SECONDS):
                    wait = RETRY_BACKOFF_SECONDS[attempt]
                    print(
                        f"[RETRY] {label} | {model_name} attempt {attempt + 1}/{max_attempts} hit spike — backing off {wait:.0f}s",
                        flush=True,
                    )
                    time.sleep(wait)
                else:
                    print(f"[FALLBACK] {label} | {model_name} exhausted retries, trying next model...", flush=True)

    emit_warning(f"gemini:{label}", f"All models/retries exhausted: {last_err}")
    return None, None


def _repair_trip_with_gemini(client: Any, operator_id: str, raw_item: dict[str, Any]) -> ExtractedTrip | None:
    """Targeted fallback ONLY when deterministic code cannot cleanly parse a quirky item."""
    prompt = (
        "Normalize this single messy Indian group-trip JSON object into the exact schema. "
        "Convert days/nights to integers, INR price to integer (omit GST), audience_pass to boolean "
        "(True only for 20s/30s solo/friends), and is_temple_pilgrimage to boolean.\n\n"
        f"Operator: {operator_id}\nRaw object: {json.dumps(raw_item, ensure_ascii=False)}"
    )
    raw_text, model_used = _call_gemini_structured(client, prompt, ExtractedTrip, f"repair:{operator_id}")
    if not raw_text:
        return None
    try:
        repaired = ExtractedTrip.model_validate_json(raw_text)
        print(f"[REPAIR OK] {operator_id} '{repaired.title}' via {model_used}", flush=True)
        return repaired
    except Exception as exc:
        emit_warning(f"repair:{operator_id}", f"Could not validate repaired trip: {exc}")
        return None


def _maybe_extract_with_gemini(
    con: duckdb.DuckDBPyConnection,
    operator_id: str,
    url: str,
    text: str,
) -> dict[str, Any] | None:
    if not GEMINI_API_KEY:
        return None

    cache_key = hashlib.sha256(f"v2:{operator_id}:{url}:{text}".encode("utf-8")).hexdigest()[:24]
    cached = con.execute("SELECT response_json, model FROM llm_cache WHERE cache_key = ?", [cache_key]).fetchone()
    if cached:
        print(f"[CACHE HIT] {operator_id} ({cached[1]})", flush=True)
        return json.loads(cached[0])

    from google import genai

    client = genai.Client(api_key=GEMINI_API_KEY, http_options={"timeout": 25000})
    prompt = (
        "Extract domestic Indian solo/friends group trips mentioned on this page into JSON. "
        "Skip international trips. Set is_temple_pilgrimage=true for religious/pilgrimage/temple tours. "
        "Set audience_pass=false for family/kids/senior/honeymoon packages. "
        "For stops, list clean Indian place names (e.g. ['Port Blair','Havelock','Neil Island']).\n\n"
        f"Operator: {operator_id}\nURL: {url}\nText:\n{text}"
    )

    raw_text, model_used = _call_gemini_structured(client, prompt, ExtractedTripsPayload, operator_id)
    if not raw_text or not model_used:
        return None

    try:
        loaded = json.loads(raw_text)
        raw_items = loaded if isinstance(loaded, list) else loaded.get("sample_trips", [])
        if not isinstance(raw_items, list):
            raw_items = []
    except Exception as exc:
        emit_warning(f"scrape:gemini:{operator_id}", f"Invalid JSON from {model_used}: {exc}")
        return None

    normalized_trips: list[dict[str, Any]] = []
    repaired_count = 0
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        trip, needs_repair = coerce_extracted_trip(item)
        if trip is None:
            continue
        if needs_repair:
            repaired = _repair_trip_with_gemini(client, operator_id, item)
            if repaired is not None:
                trip = repaired
                repaired_count += 1
        normalized_trips.append(trip.model_dump())

    parsed = {"sample_trips": normalized_trips, "model": model_used, "repaired_items": repaired_count}
    con.execute(
        "INSERT OR REPLACE INTO llm_cache (cache_key, model, response_json, created_at) VALUES (?, ?, ?, ?)",
        [cache_key, model_used, json.dumps(parsed, ensure_ascii=False), utc_now()],
    )
    print(
        f"[GEMINI OK] {operator_id} via {model_used} "
        f"({len(normalized_trips)} trips, {repaired_count} LLM-repaired)",
        flush=True,
    )
    return parsed


def scrape_starter_operators(
    con: duckdb.DuckDBPyConnection,
    operator_ids: list[str] | None = None,
    all_operators: bool = False,
) -> dict[str, int]:
    if all_operators:
        targets = [r[0] for r in con.execute("SELECT operator_id FROM operators ORDER BY operator_id").fetchall()]
    else:
        targets = operator_ids or STARTER_OPERATORS
    run_id = start_run(con, "scrape")
    fetched = 0
    new_raw = 0
    skipped = 0
    day_stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")

    rows = con.execute(
        f"SELECT operator_id, name, website FROM operators WHERE operator_id IN ({','.join(['?'] * len(targets))})",
        targets,
    ).fetchall()

    headers = {"User-Agent": HTTP_USER_AGENT, "Accept": "text/html,application/xhtml+xml"}
    with httpx.Client(headers=headers, timeout=HTTP_TIMEOUT, follow_redirects=True) as client:
        for op_id, name, website in rows:
            fetched += 1
            out_dir = RAW_DIR / op_id / day_stamp
            out_dir.mkdir(parents=True, exist_ok=True)
            meta_file = out_dir / "homepage_meta.json"
            clean_text: str | None = None
            final_url = website
            status_code = 200
            byte_count = 0

            # Fetch live HTML (polite single retry on transient error); fall back to today's cached raw HTML if already saved
            cached_text_file = out_dir / "homepage_text.txt"
            for attempt in range(2):
                try:
                    resp = client.get(website)
                    resp.raise_for_status()
                    (out_dir / "homepage.html").write_text(resp.text, encoding="utf-8")
                    clean_text = _extract_clean_text(resp.text)
                    cached_text_file.write_text(clean_text, encoding="utf-8")
                    final_url = str(resp.url)
                    status_code = resp.status_code
                    byte_count = len(resp.text)
                    break
                except Exception as exc:
                    if attempt == 0 and any(tok in str(exc) for tok in ("429", "503", "timed out")):
                        time.sleep(2.5)
                        continue
                    if cached_text_file.exists():
                        clean_text = cached_text_file.read_text(encoding="utf-8")
                        byte_count = len(clean_text)
                        emit_warning(f"scrape:{op_id}", f"Live fetch failed ({exc}); reused cached raw snapshot.")
                    else:
                        emit_warning(f"scrape:{op_id}", f"Could not fetch {website}: {exc}")

            if clean_text is None:
                skipped += 1
                continue

            extracted = _maybe_extract_with_gemini(con, op_id, final_url, clean_text)
            meta_file.write_text(
                json.dumps(
                    {
                        "operator_id": op_id,
                        "name": name,
                        "requested_url": website,
                        "final_url": final_url,
                        "status_code": status_code,
                        "bytes": byte_count,
                        "scraped_at": utc_now(),
                        "gemini_used": extracted is not None,
                        "gemini_summary": extracted,
                    },
                    indent=2,
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            new_raw += 1
            time.sleep(1.0)

    status = "ok" if new_raw > 0 else "failed"
    err = None if new_raw > 0 else "All target operator fetches failed — check network or URLs."
    finish_run(con, run_id, status, fetched, new_raw, 0, skipped, err)
    if status == "failed":
        raise RuntimeError(err)
    return {"fetched": fetched, "saved_raw": new_raw, "failed": skipped}
