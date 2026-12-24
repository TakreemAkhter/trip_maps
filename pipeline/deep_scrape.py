"""Deep trip-page link discovery & Gemini detail extractor for Wayfarer's Atlas.

Discovers exact trip-detail URLs from each operator's cached homepage HTML (and
sitemap XML when available), matches them to existing DuckDB trips, fetches each
trip-detail page politely, and extracts:
  - exact trip URL (`source_url`)
  - real upcoming departure dates (`next_batches[]`)
  - real pickup points & start city (`pickup_note`, `start_location_name`)
  - full day-by-day itinerary, inclusions/exclusions, meals, GST, sharing tier

Saves raw detail HTML under data/raw/{operator_id}/{YYYY-MM-DD}/details/.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import time
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import duckdb
import httpx
from bs4 import BeautifulSoup

from .alerts import emit_warning
from .config import (
    GEMINI_API_KEY,
    HTTP_TIMEOUT,
    HTTP_USER_AGENT,
    RAW_DIR,
    normalize_place,
)
from .db import finish_run, insert_snapshot_if_changed, start_run, utc_now
from .schemas import DeepTripDetail
from .scraper import _call_gemini_structured, _extract_clean_text
from .test_data_quality import DEST_COHERENCE_TERMS, find_international_token

URL_SKIP_PATTERNS = (
    "/blog", "/about", "/contact", "/privacy", "/terms", "/faq", "/refund",
    "/cancel", "/career", "/gallery", "/login", "/signup", "/cart", "/checkout",
    "mailto:", "tel:", "whatsapp", "instagram.com", "facebook.com", "youtube.com",
    "twitter.com", "linkedin.com", "play.google", "apps.apple",
)
URL_KEEP_HINTS = (
    "trip", "trek", "tour", "package", "itinerar", "backpacking", "expedition",
    "getaway", "experience", "escape", "spiti", "ladakh", "kerala", "meghalaya",
    "andaman", "goa", "gokarna", "kasol", "manali", "bir", "wayanad", "munnar",
    "varkala", "alleppey", "rishikesh", "jaisalmer", "kutch", "shillong", "dawki",
    "cherrapunji",
)

STOP_WORDS = {
    "the", "and", "for", "with", "from", "trip", "tour", "package", "backpacking",
    "expedition", "escape", "trail", "circuit", "days", "nights", "special", "best",
    "india", "valley", "edition", "weekend", "group", "strangers", "slow", "social",
    # Prevent matching completely different trips on generic seasonal/promo tokens!
    "december", "january", "february", "march", "april", "may", "june", "july",
    "august", "september", "october", "november", "xmas", "christmas", "new", "year",
    "nye", "holi", "diwali", "winter", "summer", "short", "full", "budget", "bliss",
    "girls", "all", "boys", "party", "bus", "road", "bike", "ride", "frozen", "offbeat",
    "spl", "batch", "celebration", "2025", "2026", "2027", "4x4", "in", "to", "of",
}

FRIENDLY_CITY = {
    "bengaluru": "Bengaluru",
    "delhi": "Delhi",
    "mumbai": "Mumbai",
    "hyderabad": "Hyderabad",
    "kochi": "Kochi",
    "guwahati": "Guwahati",
    "port_blair": "Port Blair",
}


def _tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+", text.lower()) if len(t) >= 3 and t not in STOP_WORDS}


def _discover_links_from_html(html: str, base_url: str) -> list[tuple[str, str]]:
    """Return list of (absolute_url, link_text) on the same domain looking like trip detail pages."""
    soup = BeautifulSoup(html, "html.parser")
    base_host = urlparse(base_url).netloc.replace("www.", "").lower()
    seen: set[str] = set()
    results: list[tuple[str, str]] = []

    for a in soup.find_all("a", href=True):
        raw_href = str(a["href"]).strip()
        if not raw_href or raw_href.startswith("#"):
            continue
        abs_url = urljoin(base_url, raw_href).split("#")[0].rstrip("/")
        low_url = abs_url.lower()
        parsed = urlparse(abs_url)
        host = parsed.netloc.replace("www.", "").lower()
        if host != base_host or len(parsed.path.strip("/")) < 4:
            continue
        if any(p in low_url for p in URL_SKIP_PATTERNS):
            continue
        if not any(h in low_url for h in URL_KEEP_HINTS):
            continue
        if abs_url in seen:
            continue
        seen.add(abs_url)
        label = " ".join(a.get_text(" ", strip=True).split())[:120]
        results.append((abs_url, label))

    return results


def _best_link_for_trip(title: str, stop_ids: list[str], links: list[tuple[str, str]]) -> str | None:
    t_toks = _tokens(title)
    if not t_toks:
        return None
    # Require at least 1 real geographic token match from the trip's destination(s)
    geo_tokens: set[str] = set()
    for did in stop_ids:
        geo_tokens.update(tok for term in DEST_COHERENCE_TERMS.get(did, (did,)) for tok in _tokens(term))
    required_geo = (t_toks & geo_tokens) or geo_tokens

    best_url = None
    best_score = 0.0
    for url, label in links:
        # Never match international tour URLs!
        if find_international_token(url.replace("-", " ").replace("_", " ")):
            continue
        path_toks = _tokens(urlparse(url).path.replace("-", " ").replace("_", " "))
        lbl_toks = _tokens(label)
        cand_toks = path_toks | lbl_toks
        if not cand_toks:
            continue
        # Hard guard: URL/label must mention at least one geographic token for this trip
        if required_geo and not (required_geo & cand_toks):
            continue
        overlap = len(t_toks & cand_toks)
        if overlap == 0:
            continue
        score = overlap / len(t_toks) + 0.08 * (overlap / len(cand_toks))
        depth = len([seg for seg in urlparse(url).path.split("/") if seg])
        if depth >= 2:
            score += 0.15
        if score > best_score:
            best_score = score
            best_url = url
    return best_url if best_score >= 0.55 else None


def deep_scrape_trip_pages(
    con: duckdb.DuckDBPyConnection,
    max_pages: int = 36,
) -> dict[str, int]:
    """Match & deep-scrape up to `max_pages` exact trip-detail URLs across operators."""
    if not GEMINI_API_KEY:
        print("[WARN] GEMINI_API_KEY not set — skipping Gemini deep-page extraction.", flush=True)
        return {"matched": 0, "scraped": 0, "updated": 0}

    from google import genai

    client = genai.Client(api_key=GEMINI_API_KEY, http_options={"timeout": 28000})
    run_id = start_run(con, "deep_scrape")
    day_stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")

    # Map latest cached homepage HTML per operator
    latest_html: dict[str, tuple[Path, str]] = {}
    op_sites = {r[0]: r[1] for r in con.execute("SELECT operator_id, website FROM operators").fetchall()}
    for hp in sorted(RAW_DIR.glob("*/????-??-??/homepage.html")):
        op_id = hp.parent.parent.name
        if op_id in op_sites:
            latest_html[op_id] = (hp, op_sites[op_id])

    # Discover candidate trip URLs per operator once
    links_by_op: dict[str, list[tuple[str, str]]] = {}
    for op_id, (hp_path, site_url) in latest_html.items():
        try:
            html = hp_path.read_text(encoding="utf-8", errors="ignore")
            links_by_op[op_id] = _discover_links_from_html(html, site_url)
        except Exception:
            links_by_op[op_id] = []

    # Prioritize trips that still point to a bare homepage or have empty upcoming batches
    trip_rows = con.execute(
        """
        SELECT t.trip_id, t.operator_id, t.title, t.source_url, t.days, t.nights,
               s.headline_price, s.sharing_tier, s.gst_included, s.est_total_price,
               s.group_size_min, s.group_size_max, s.meals_summary,
               s.inclusions_json, s.exclusions_json, s.transit_summary,
               s.itinerary_json, s.next_batches_json, s.review_signal_json
        FROM trips t
        INNER JOIN latest_trip_snapshots s ON s.trip_id = t.trip_id
        WHERE t.audience_pass = TRUE AND t.is_temple_pilgrimage = FALSE
        ORDER BY (CASE WHEN s.next_batches_json = '[]' THEN 0 ELSE 1 END), t.operator_id, t.trip_id
        """
    ).fetchall()

    matched = 0
    scraped = 0
    updated = 0
    skipped = 0
    headers = {"User-Agent": HTTP_USER_AGENT, "Accept": "text/html,application/xhtml+xml"}

    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")

    with httpx.Client(headers=headers, timeout=HTTP_TIMEOUT, follow_redirects=True) as http:
        for row in trip_rows:
            if scraped >= max_pages:
                break
            tid, op_id, title, curr_url = row[0], row[1], row[2], row[3]
            cand_links = links_by_op.get(op_id) or []
            if not cand_links:
                continue

            trip_stop_ids = [
                r[0] for r in con.execute("SELECT destination_id FROM trip_stops WHERE trip_id = ?", [tid]).fetchall()
            ]
            deep_url = _best_link_for_trip(title, trip_stop_ids, cand_links)
            if not deep_url:
                continue
            matched += 1

            # Skip if already pointing at the exact same deep URL AND already has upcoming batches
            existing_batches = json.loads(row[17] or "[]")
            if curr_url.rstrip("/") == deep_url.rstrip("/") and len(existing_batches) > 0:
                skipped += 1
                continue

            slug_hash = hashlib.sha1(deep_url.encode("utf-8")).hexdigest()[:12]
            detail_dir = RAW_DIR / op_id / day_stamp / "details"
            detail_dir.mkdir(parents=True, exist_ok=True)
            html_file = detail_dir / f"{slug_hash}.html"

            try:
                if html_file.exists():
                    page_html = html_file.read_text(encoding="utf-8", errors="ignore")
                else:
                    resp = http.get(deep_url)
                    resp.raise_for_status()
                    page_html = resp.text
                    html_file.write_text(page_html, encoding="utf-8")
                    time.sleep(0.5)
                scraped += 1
            except Exception as exc:
                emit_warning(f"deep:{op_id}:{tid}", f"Failed {deep_url}: {exc}")
                skipped += 1
                continue

            clean_text = _extract_clean_text(page_html, max_chars=14000)
            cache_key = hashlib.sha256(f"deep-v1:{deep_url}:{clean_text[:6000]}".encode("utf-8")).hexdigest()[:24]
            cached = con.execute("SELECT response_json FROM llm_cache WHERE cache_key = ?", [cache_key]).fetchone()
            detail: DeepTripDetail | None = None

            if cached:
                try:
                    detail = DeepTripDetail.model_validate_json(cached[0])
                except Exception:
                    detail = None

            if detail is None:
                prompt = (
                    f"Today's date is {today_str}. Extract structured trip details from this Indian group-trip page. "
                    "Pay special attention to:\n"
                    "- upcoming_batches: concrete upcoming departure dates in YYYY-MM-DD format (only dates >= today!)\n"
                    "- pickup_points: exact pickup/assembly locations (e.g. 'Majnu Ka Tilla', 'Indiranagar', 'Kochi Airport')\n"
                    "- start_city: city where the trip officially starts\n"
                    "- gst_included: true if price explicitly includes GST, false if '+5% GST' / extra, else null\n"
                    "- headline_price_inr: integer lowest advertised price\n"
                    "- itinerary: concise ordered day-by-day summary\n\n"
                    f"Trip URL: {deep_url}\nExpected Title: {title}\nPage Text:\n{clean_text}"
                )
                raw_text, model_used = _call_gemini_structured(client, prompt, DeepTripDetail, f"deep:{op_id}")
                if not raw_text:
                    # Still upgrade source_url so link lands on the real trip page instead of homepage!
                    con.execute("UPDATE trips SET source_url = ? WHERE trip_id = ?", [deep_url, tid])
                    updated += 1
                    continue
                try:
                    detail = DeepTripDetail.model_validate_json(raw_text)
                    con.execute(
                        "INSERT OR REPLACE INTO llm_cache (cache_key, model, response_json, created_at) VALUES (?, ?, ?, ?)",
                        [cache_key, model_used or "gemini", detail.model_dump_json(), utc_now()],
                    )
                except Exception as exc:
                    emit_warning(f"deep:parse:{op_id}", f"Schema parse error on {deep_url}: {exc}")
                    con.execute("UPDATE trips SET source_url = ? WHERE trip_id = ?", [deep_url, tid])
                    updated += 1
                    continue

            # Hard post-extraction guard: NEVER overwrite a domestic trip with mismatched/international content!
            extracted_blob = " ".join([
                deep_url,
                detail.title or "",
                detail.start_city or "",
                " ".join(detail.pickup_points),
                " ".join(f"{d.title} {d.summary}" for d in detail.itinerary),
            ])
            intl_hit = find_international_token(extracted_blob)
            if intl_hit:
                emit_warning(f"deep:reject:{op_id}:{tid}", f"Rejected international content ('{intl_hit}') from {deep_url}")
                skipped += 1
                continue
            if detail.itinerary and trip_stop_ids:
                expected_terms = {
                    term for did in trip_stop_ids for term in DEST_COHERENCE_TERMS.get(did, (did.replace("_", " "),))
                }
                itin_blob = " ".join(f"{d.title} {d.summary}" for d in detail.itinerary).lower()
                if not any(term in itin_blob for term in expected_terms):
                    emit_warning(f"deep:reject:{op_id}:{tid}", f"Rejected mismatched itinerary for {trip_stop_ids} from {deep_url}")
                    skipped += 1
                    continue

            # Filter upcoming dates strictly >= today & valid YYYY-MM-DD
            clean_batches: list[dict[str, Any]] = []
            for b in detail.upcoming_batches:
                if re.fullmatch(r"\d{4}-\d{2}-\d{2}", b.date) and b.date >= today_str:
                    st = b.status if b.status in ("open", "filling_fast", "waitlist") else "open"
                    clean_batches.append({"date": b.date, "status": st, "price_override": b.price_override})

            # Merge cleanly — NEVER clobber richer existing fields with empty LLM lists!
            new_price = detail.headline_price_inr if detail.headline_price_inr and detail.headline_price_inr >= 1500 else row[6]
            new_gst = detail.gst_included if detail.gst_included is not None else row[8]
            new_est = int(round(new_price * 1.05)) if new_gst is False else (new_price if new_gst is True else row[9])
            if new_est < new_price:
                new_est = int(round(new_price * 1.05))

            new_pickup = ", ".join(detail.pickup_points[:4]) if detail.pickup_points else None
            start_city = detail.start_city
            if start_city:
                norm_sc = normalize_place(start_city)
                start_type = "major_hub" if norm_sc in ("bengaluru", "delhi", "mumbai", "hyderabad") else "gateway_city"
                friendly_sc = FRIENDLY_CITY.get(norm_sc, start_city.strip())
                con.execute(
                    "UPDATE trips SET source_url = ?, start_type = ?, start_location_id = ?, start_location_name = ?, pickup_note = COALESCE(?, pickup_note) WHERE trip_id = ?",
                    [deep_url, start_type, norm_sc, friendly_sc, new_pickup, tid],
                )
            else:
                con.execute(
                    "UPDATE trips SET source_url = ?, pickup_note = COALESCE(?, pickup_note) WHERE trip_id = ?",
                    [deep_url, new_pickup, tid],
                )

            existing_inclusions = json.loads(row[13] or "[]")
            existing_exclusions = json.loads(row[14] or "[]")
            existing_itin = json.loads(row[16] or "[]")
            new_inclusions = detail.inclusions if len(detail.inclusions) >= 2 else existing_inclusions
            new_exclusions = detail.exclusions if len(detail.exclusions) >= 2 else existing_exclusions
            new_itin = (
                [d.model_dump() for d in detail.itinerary]
                if len(detail.itinerary) >= max(2, len(existing_itin))
                else existing_itin
            )
            new_batches = clean_batches if clean_batches else existing_batches

            snap = {
                "headline_price": new_price,
                "est_total_price": new_est,
                "sharing_tier": detail.sharing_tier or row[7],
                "gst_included": new_gst,
                "group_size_min": detail.group_size_min or row[10],
                "group_size_max": detail.group_size_max or row[11],
                "meals_summary": detail.meals_summary or row[12],
                "inclusions": new_inclusions,
                "exclusions": new_exclusions,
                "transit_summary": row[15],
                "itinerary": new_itin,
                "next_batches": new_batches,
                "review_signal": json.loads(row[18]) if row[18] else None,
            }
            insert_snapshot_if_changed(con, run_id, tid, snap, utc_now())
            updated += 1
            print(
                f"[DEEP OK] {op_id} | {title[:32]} -> {len(clean_batches)} dates, "
                f"{len(new_itin)}d itin, pickup={'YES' if new_pickup else 'no'}",
                flush=True,
            )

    finish_run(con, run_id, "ok", matched, updated, 0, skipped)
    return {"matched": matched, "scraped": scraped, "updated": updated, "skipped": skipped}
