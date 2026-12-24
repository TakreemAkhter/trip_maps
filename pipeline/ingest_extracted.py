"""Thin mapper loading validated Gemini-extracted trips into DuckDB Gold tables.

Reads latest `homepage_meta.json` files from `data/raw/`, maps destination stops
onto known DuckDB `destinations`, applies hard temple/family exclusion gates, and
upserts into `trips` + `trip_stops` + append-only `trip_snapshots`.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import duckdb

from .config import (
    RAW_DIR,
    is_temple_pilgrimage,
    normalize_place,
    passes_audience_gate,
)
from .db import finish_run, insert_snapshot_if_changed, start_run, utc_now

STOP_KEYWORDS: dict[str, str] = {
    "spiti": "spiti",
    "kaza": "spiti",
    "kasol": "kasol",
    "tosh": "kasol",
    "kheerganga": "kasol",
    "manali": "manali",
    "bir": "bir",
    "leh": "leh",
    "ladakh": "leh",
    "pangong": "leh",
    "nubra": "leh",
    "rishikesh": "rishikesh",
    "chopta": "rishikesh",
    "kutch": "kutch",
    "rann": "kutch",
    "jaisalmer": "jaisalmer",
    "jaipur": "jaipur",
    "udaipur": "udaipur",
    "pushkar": "jaipur",
    "rajasthan": "jaipur",
    "gokarna": "gokarna",
    "goa": "goa",
    "coorg": "coorg",
    "chikmagalur": "coorg",
    "chikkamagaluru": "coorg",
    "kudremukh": "coorg",
    "hampi": "hampi",
    "wayanad": "wayanad",
    "munnar": "munnar",
    "kerala": "munnar",
    "alleppey": "alleppey",
    "alappuzha": "alleppey",
    "varkala": "varkala",
    "shillong": "shillong",
    "cherrapunji": "cherrapunji",
    "cherrapunjee": "cherrapunji",
    "sohra": "cherrapunji",
    "dawki": "dawki",
    "shnongpdeng": "dawki",
    "meghalaya": "shillong",
    "port blair": "port_blair",
    "havelock": "havelock",
    "swaraj dweep": "havelock",
    "neil": "neil",
    "shaheed dweep": "neil",
    "andaman": "port_blair",
    "himachal": "manali",
    "jibhi": "jibhi_tirthan",
    "tirthan": "jibhi_tirthan",
    "dharamshala": "bir",
    "mcleodganj": "bir",
    "kashmir": "kashmir",
    "srinagar": "kashmir",
    "gulmarg": "kashmir",
    "pahalgam": "kashmir",
    "sonamarg": "kashmir",
    "uttarakhand": "rishikesh",
    "kedarkantha": "kedarkantha",
    "tungnath": "rishikesh",
    "chopta": "rishikesh",
    "nag tibba": "rishikesh",
    "kaziranga": "shillong",
    "tawang": "tawang",
    "sela": "tawang",
    "arunachal": "tawang",
}

MAJOR_HUBS = {"bengaluru", "delhi", "mumbai", "hyderabad"}


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:48]


def _match_stops(title: str, raw_stops: list[str], valid_dest_ids: set[str]) -> list[str]:
    blob = " ".join([title, *raw_stops]).lower()
    matched: list[str] = []
    # Expand shorthand "andaman" to classic 3-island circuit only when no specific island named
    has_specific_andaman = any(k in blob for k in ("havelock", "swaraj", "neil", "shaheed", "port blair"))
    for kw, dest_id in STOP_KEYWORDS.items():
        if dest_id not in valid_dest_ids:
            continue
        if kw == "andaman" and has_specific_andaman:
            continue
        if re.search(rf"\b{re.escape(kw)}\b", blob) and dest_id not in matched:
            matched.append(dest_id)
    if matched == ["port_blair"] and "andaman" in blob:
        return [d for d in ("port_blair", "havelock", "neil") if d in valid_dest_ids]
    return matched


def _infer_sprite(blob: str) -> str:
    low = blob.lower()
    if any(k in low for k in ("andaman", "island", "havelock", "neil")):
        return "island"
    if any(k in low for k in ("goa", "gokarna", "varkala", "beach", "coast")):
        return "beach"
    if any(k in low for k in ("spiti", "ladakh", "road trip", "bike", "expedition")):
        return "suv"
    if any(k in low for k in ("camp", "dune", "kutch", "jaisalmer", "rafting")):
        return "camp"
    if any(k in low for k in ("trek", "peak", "pass")):
        return "trekker"
    return "hiker"


def ingest_gemini_extractions(con: duckdb.DuckDBPyConnection) -> dict[str, int]:
    run_id = start_run(con, "ingest_gemini")
    seen = 0
    new_inserts = 0
    changed_inserts = 0
    skipped = 0

    valid_dests = {r[0] for r in con.execute("SELECT destination_id FROM destinations").fetchall()}
    op_websites = {r[0]: r[1] for r in con.execute("SELECT operator_id, website FROM operators").fetchall()}

    # Pick latest homepage_meta.json per operator
    latest_by_op: dict[str, Path] = {}
    for mf in sorted(RAW_DIR.glob("*/????-??-??/homepage_meta.json")):
        latest_by_op[mf.parent.parent.name] = mf

    try:
        for op_id, mf in latest_by_op.items():
            if op_id not in op_websites:
                continue
            payload = json.loads(mf.read_text(encoding="utf-8"))
            summary = payload.get("gemini_summary") or {}
            items = summary.get("sample_trips") or []
            scraped_at = payload.get("scraped_at") or utc_now()
            source_url = payload.get("final_url") or op_websites[op_id]

            for item in items:
                seen += 1
                title = str(item.get("title") or "").strip()
                price = item.get("headline_price_inr")
                days = item.get("days")
                if not title or not isinstance(price, int) or price < 1500 or not isinstance(days, int) or days < 1:
                    skipped += 1
                    continue

                temple_flag = bool(item.get("is_temple_pilgrimage")) or is_temple_pilgrimage(title)
                aud_ok = bool(item.get("audience_pass", True)) and passes_audience_gate(title)
                if temple_flag or not aud_ok:
                    skipped += 1
                    continue

                stops = _match_stops(title, item.get("stops") or [], valid_dests)
                if not stops:
                    skipped += 1
                    continue

                # Avoid colliding with rich hand-curated seed rows for same operator + exact title
                trip_key = f"live-{op_id}-{_slug(title)}-{days}d"
                existing_same = con.execute(
                    "SELECT trip_id FROM trips WHERE operator_id = ? AND lower(title) = lower(?)",
                    [op_id, title],
                ).fetchone()
                trip_id = existing_same[0] if existing_same else trip_key
                nights = item.get("nights") if isinstance(item.get("nights"), int) else max(0, days - 1)
                start_raw = str(item.get("start_city") or "").strip()
                start_id = normalize_place(start_raw) if start_raw else stops[0]
                friendly_map = {"bengaluru": "Bengaluru", "mumbai": "Mumbai", "delhi": "Delhi", "hyderabad": "Hyderabad", "kochi": "Kochi"}
                start_name = friendly_map.get(start_id, start_raw) if start_raw else "Check operator site"
                start_type = "major_hub" if start_id in MAJOR_HUBS else "gateway_city"
                scope = "multi_spot_circuit" if len(stops) >= 2 else "single_spot"
                est_total = int(round(price * 1.05))  # assume +5% GST until detail page confirms

                con.execute(
                    """
                    INSERT INTO trips (
                        trip_id, trip_key, operator_id, source_url, title,
                        days, nights, trip_scope, edition_label,
                        start_type, start_location_id, start_location_name, pickup_note,
                        vibes_json, style_sprite, active_months_json,
                        is_temple_pilgrimage, audience_pass
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, FALSE, TRUE)
                    ON CONFLICT (trip_id) DO UPDATE SET
                        headline_price_dummy = NULL
                    """.replace(
                        "headline_price_dummy = NULL",
                        "source_url = excluded.source_url, days = excluded.days, nights = excluded.nights",
                    ),
                    [
                        trip_id,
                        trip_key,
                        op_id,
                        source_url,
                        title,
                        days,
                        nights,
                        scope,
                        start_type,
                        start_id,
                        start_name,
                        "Auto-extracted from operator homepage via Gemini — verify pickup/dates on site.",
                        json.dumps(["solo", "friends"]),
                        _infer_sprite(title),
                        json.dumps(list(range(1, 13))),
                    ],
                )

                # Only replace stops on newly created live rows (preserve curated multi-stop nights)
                if existing_same is None:
                    con.execute("DELETE FROM trip_stops WHERE trip_id = ?", [trip_id])
                    per_stop = max(1, nights // len(stops))
                    for idx, did in enumerate(stops, start=1):
                        con.execute(
                            "INSERT INTO trip_stops (trip_id, destination_id, stop_order, nights_at_stop) VALUES (?, ?, ?, ?)",
                            [trip_id, did, idx, per_stop],
                        )

                snap_payload: dict[str, Any] = {
                    "headline_price": price,
                    "est_total_price": est_total,
                    "sharing_tier": "Lowest advertised",
                    "gst_included": False,
                    "group_size_min": None,
                    "group_size_max": None,
                    "meals_summary": "Check operator site",
                    "inclusions": ["Auto-extracted listing — verify full inclusions on operator site"],
                    "exclusions": ["Assumed +5% GST extra until trip-detail page parsed", "Transit to gateway if separate"],
                    "transit_summary": "Extracted from homepage summary",
                    "itinerary": [],
                    "next_batches": [],
                    "review_signal": None,
                }
                outcome = insert_snapshot_if_changed(con, run_id, trip_id, snap_payload, scraped_at)
                if outcome == "new":
                    new_inserts += 1
                elif outcome == "changed":
                    changed_inserts += 1
                else:
                    skipped += 1

        finish_run(con, run_id, "ok", seen, new_inserts, changed_inserts, skipped)
        return {"seen": seen, "new": new_inserts, "changed": changed_inserts, "skipped": skipped}
    except Exception as exc:
        finish_run(con, run_id, "failed", seen, new_inserts, changed_inserts, skipped, str(exc))
        raise
