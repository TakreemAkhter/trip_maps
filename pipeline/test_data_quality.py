"""Compact data-quality gate for DuckDB Gold & Gemini-extracted trip data.

Catches:
1. Duplicate trip_keys
2. Invalid URLs, durations, INR ranges, est_total < headline
3. Temple/pilgrimage or family/kids leaks
4. Orphan/missing trip_stops
5. International leaks (Vietnam, Bali, Dubai, Baku, Almaty, etc.)
6. Title <-> URL / Pickup / Itinerary mismatch (e.g. 'Spiti' trip containing 'Ho Chi Minh')
7. Extreme snapshot price jumps (>120% surge) indicating a mismatched deep scrape

Run standalone anytime:
    python -m pipeline.test_data_quality
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from .backfill_stops import find_mentioned_destinations
from .config import DB_PATH, RAW_DIR, is_temple_pilgrimage, passes_audience_gate
from .db import connect

INTERNATIONAL_TOKENS = (
    "vietnam", "ho chi minh", "ho-chi-minh", "danang", "da nang", "hanoi", "sgn",
    "cu chi", "bui vien", "bali", "ubud", "indonesia", "thailand", "bangkok",
    "phuket", "krabi", "koh phi phi", "chiang mai", "dubai", "abu dhabi", "uae",
    "almaty", "kazakhstan", "baku", "azerbaijan", "tbilisi", "georgia", "uzbekistan",
    "tashkent", "samarkand", "japan", "tokyo", "kyoto", "osaka", "europe", "swiss",
    "switzerland", "paris", "italy", "greece", "turkey", "istanbul", "cappadocia",
    "egypt", "cairo", "kenya", "nairobi", "singapore", "malaysia", "kuala lumpur",
    "sri lanka", "colombo", "kandy", "elle", "maldives", "male", "cambodia",
    "phnom penh", "oman", "muscat", "nepal", "kathmandu", "pokhara", "bhutan",
    "thimphu", "paro",
)

# Expected geographic keywords per destination_id for title <-> content coherence
DEST_COHERENCE_TERMS: dict[str, tuple[str, ...]] = {
    "spiti": ("spiti", "kaza", "shimla", "kalpa", "kinnaur", "tabo", "chandratal", "manali", "himachal", "key", "kibber", "langza", "komic", "hikkim", "gue", "nako", "sangla", "chitkul", "losar", "kunzum"),
    "kasol": ("kasol", "tosh", "kheerganga", "parvati", "barshaini", "chalal", "bhuntar", "malana", "himachal", "manali"),
    "manali": ("manali", "solang", "sissu", "atal", "kasol", "rohtang", "beas", "kullu", "himachal"),
    "jibhi_tirthan": ("jibhi", "tirthan", "jalori", "serolsar", "shoja", "aut", "banjar", "himachal"),
    "bir": ("bir", "billing", "kangra", "dharamshala", "mcleodganj", "triund", "himachal", "palampur"),
    "leh": ("leh", "ladakh", "nubra", "pangong", "hanle", "umling", "khardung", "turtuk", "zanskar", "chang la", "srinagar", "manali"),
    "kashmir": ("kashmir", "srinagar", "gulmarg", "pahalgam", "sonamarg", "dal lake", "great lakes", "doodhpathri"),
    "rishikesh": ("rishikesh", "shivpuri", "ganga", "chopta", "tungnath", "chandrashila", "deoriatal", "uttarakhand", "haridwar", "dehradun", "nag tibba", "mussoorie"),
    "kedarkantha": ("kedarkantha", "sankri", "juda ka talab", "dehradun", "uttarakhand", "govind"),
    "kutch": ("kutch", "bhuj", "dhordo", "dholavira", "white rann", "rann", "gujarat", "kalo dungar"),
    "jaisalmer": ("jaisalmer", "sam", "thar", "kuldhara", "rajasthan", "jodhpur", "gadisar", "longewala"),
    "jaipur": ("jaipur", "nahargarh", "amber", "amer", "hawa mahal", "pushkar", "rajasthan", "ajmer"),
    "udaipur": ("udaipur", "pichola", "fateh sagar", "mewar", "rajasthan", "kumbhalgarh", "mount abu"),
    "goa": ("goa", "anjuna", "baga", "calangute", "panaji", "fontainhas", "morjim", "arambol", "palolem", "vagator", "dudhsagar"),
    "gokarna": ("gokarna", "honnavar", "om beach", "kudle", "belekan", "mirjan", "yana", "murdeshwar", "dandeli", "karnataka"),
    "coorg": ("coorg", "madikeri", "chikmagalur", "chikkamagaluru", "mullayanagiri", "kudremukh", "tadiandamol", "sakleshpur", "kumara", "hebbe", "abbey", "karnataka", "netravati"),
    "hampi": ("hampi", "hospet", "vijayanagara", "tungabhadra", "sanapur", "hippie island", "badami", "karnataka"),
    "wayanad": ("wayanad", "chembra", "edakkal", "banasura", "kalpetta", "soochipara", "kerala"),
    "munnar": ("munnar", "kolukkumalai", "mattupetty", "eravikulam", "idukki", "kochi", "kerala", "suryanelli", "vattavada"),
    "alleppey": ("alleppey", "alappuzha", "kuttanad", "marari", "backwater", "houseboat", "kochi", "kerala", "kumarakom"),
    "varkala": ("varkala", "munroe", "jatayu", "trivandrum", "kerala", "cliff", "kochi", "kovalam"),
    "shillong": ("shillong", "umiam", "laitlum", "mawphlang", "meghalaya", "guwahati", "kaziranga", "assam", "krang suri", "cherrapunji", "dawki"),
    "cherrapunji": ("cherrapunji", "cherrapunjee", "sohra", "nongriat", "nohkalikai", "wei sawdong", "meghalaya", "shillong", "guwahati"),
    "dawki": ("dawki", "shnongpdeng", "umngot", "mawlynnong", "meghalaya", "shillong", "guwahati"),
    "tawang": ("tawang", "sela", "bomdila", "dirang", "bumla", "arunachal", "guwahati", "tezpur", "kaziranga", "ziro"),
    "port_blair": ("port blair", "andaman", "cellular jail", "corbyn", "ross island", "havelock", "neil", "baratang", "sri vijaya"),
    "havelock": ("havelock", "swaraj", "radhanagar", "elephant beach", "kalapathar", "andaman", "port blair", "neil"),
    "neil": ("neil", "shaheed", "bharatpur", "laxmanpur", "sitapur", "andaman", "port blair", "havelock"),
}


def find_international_token(text: str) -> str | None:
    low = text.lower()
    for tok in INTERNATIONAL_TOKENS:
        if re.search(rf"(?<![a-z]){re.escape(tok)}(?![a-z])", low):
            return tok
    return None


def run_checks() -> int:
    errors: list[str] = []
    warnings: list[str] = []

    if not DB_PATH.exists():
        print(f"[FAIL] DuckDB missing: {DB_PATH}")
        return 1

    con = connect(DB_PATH)
    try:
        dupes = con.execute(
            "SELECT trip_key, count(*) c FROM trips GROUP BY trip_key HAVING c > 1"
        ).fetchall()
        if dupes:
            errors.append(f"Duplicate trip_keys: {dupes}")

        stops_by_trip: dict[str, list[str]] = {}
        for tid, did in con.execute("SELECT trip_id, destination_id FROM trip_stops").fetchall():
            stops_by_trip.setdefault(tid, []).append(did)

        rows = con.execute(
            """
            SELECT t.trip_id, t.title, t.source_url, t.days, t.nights,
                   t.is_temple_pilgrimage, t.audience_pass,
                   t.start_location_name, t.pickup_note,
                   s.headline_price, s.est_total_price, s.prev_est_total_price,
                   s.itinerary_json
            FROM trips t
            INNER JOIN latest_trip_snapshots s ON s.trip_id = t.trip_id
            WHERE t.audience_pass = TRUE AND t.is_temple_pilgrimage = FALSE
            """
        ).fetchall()

        if not rows:
            errors.append("No active trips found in latest_trip_snapshots!")

        for (
            tid, title, url, days, nights, temple_flag, aud_ok,
            start_name, pickup, headline, est_total, prev_total, itin_json,
        ) in rows:
            if not url.startswith(("https://", "http://")):
                errors.append(f"{tid}: invalid source_url '{url}'")
            if days < 1 or days > 25 or nights < 0 or nights > days:
                errors.append(f"{tid}: suspicious duration {days}D/{nights}N")
            if headline < 1500 or headline > 250000:
                errors.append(f"{tid}: out-of-range headline_price ₹{headline}")
            if est_total < headline:
                errors.append(f"{tid}: est_total_price (₹{est_total}) < headline_price (₹{headline})")
            if temple_flag or is_temple_pilgrimage(title):
                errors.append(f"{tid}: temple/pilgrimage trip leaked into active set: '{title}'")
            if not aud_ok or not passes_audience_gate(title):
                errors.append(f"{tid}: family/kids trip leaked into active set: '{title}'")

            # NEW CHECK 5: International destination leak detector
            content_blob = f"{title} {url} {start_name or ''} {pickup or ''} {itin_json or ''}"
            intl_hit = find_international_token(content_blob)
            if intl_hit:
                errors.append(f"{tid} ('{title}'): INTERNATIONAL LEAK detected ('{intl_hit}') in content/URL/itinerary!")

            # NEW CHECK 6: Title/Stops <-> Itinerary coherence detector
            itin_list = json.loads(itin_json or "[]")
            t_stops = stops_by_trip.get(tid, [])
            if itin_list and t_stops:
                expected_terms: set[str] = set()
                for did in t_stops:
                    expected_terms.update(DEST_COHERENCE_TERMS.get(did, (did.replace("_", " "),)))
                itin_blob = " ".join(f"{d.get('title', '')} {d.get('summary', '')}" for d in itin_list).lower()
                if not any(term in itin_blob for term in expected_terms):
                    errors.append(
                        f"{tid} ('{title}'): MISMATCHED ITINERARY — itinerary never mentions expected region terms for {t_stops}!"
                    )

            # NEW CHECK 7: Suspicious extreme deep-scrape price jump (>120%)
            if prev_total and prev_total > 0 and (est_total - prev_total) / prev_total > 1.2:
                warnings.append(
                    f"{tid} ('{title}'): huge price jump ₹{prev_total} -> ₹{est_total} (+{round((est_total-prev_total)*100/prev_total)}%) — verify URL match!"
                )

        orphan_stops = con.execute(
            """
            SELECT ts.trip_id, ts.destination_id
            FROM trip_stops ts
            LEFT JOIN destinations d ON d.destination_id = ts.destination_id
            WHERE d.destination_id IS NULL
            """
        ).fetchall()
        if orphan_stops:
            errors.append(f"Orphan trip_stops referencing unknown destinations: {orphan_stops}")

        no_stop_trips = con.execute(
            """
            SELECT t.trip_id FROM trips t
            LEFT JOIN trip_stops ts ON ts.trip_id = t.trip_id
            WHERE ts.trip_id IS NULL AND t.audience_pass = TRUE AND t.is_temple_pilgrimage = FALSE
            """
        ).fetchall()
        if no_stop_trips:
            errors.append(f"Trips with zero stops: {no_stop_trips}")

        # CHECK 8: Zero-trip / orphan destination pins rendered on the map
        valid_dests = {r[0] for r in con.execute("SELECT destination_id FROM destinations").fetchall()}
        dest_counts = dict(
            con.execute(
                """
                SELECT d.destination_id, COUNT(DISTINCT t.trip_id) AS cnt
                FROM destinations d
                LEFT JOIN trip_stops ts ON ts.destination_id = d.destination_id
                LEFT JOIN trips t ON t.trip_id = ts.trip_id AND t.audience_pass = TRUE AND t.is_temple_pilgrimage = FALSE
                GROUP BY d.destination_id
                """
            ).fetchall()
        )
        zero_trip_dests = sorted(did for did, cnt in dest_counts.items() if cnt == 0)
        if zero_trip_dests:
            errors.append(f"ZERO-TRIP MAP PINS (no standalone or circuit trips linked): {zero_trip_dests}")

        # CHECK 9: Missing trip_stops links (trip title/itinerary mentions a known map pin not in trip_stops)
        for tid, title, _url, _days, _nights, _t, _a, _sn, _pk, _hl, _et, _pt, itin_json in rows:
            curr_stops = set(stops_by_trip.get(tid, []))
            mentioned = [did for _, did in find_mentioned_destinations(title, itin_json, valid_dests)]
            missing = [did for did in mentioned if did not in curr_stops]
            if missing:
                errors.append(
                    f"{tid} ('{title}'): UNLINKED STOP(S) {missing} mentioned in title/itinerary but missing from trip_stops {sorted(curr_stops)}"
                )

        meta_files = sorted(Path(RAW_DIR).glob("*/????-??-??/homepage_meta.json"))
        gemini_ok = 0
        gemini_items = 0
        for mf in meta_files:
            payload = json.loads(mf.read_text(encoding="utf-8"))
            if not payload.get("gemini_used"):
                continue
            gemini_ok += 1
            sample_trips = (payload.get("gemini_summary") or {}).get("sample_trips") or []
            if isinstance(sample_trips, list):
                gemini_items += len(sample_trips)

        cache_count = con.execute("SELECT count(*) FROM llm_cache").fetchone()[0]
    finally:
        con.close()

    print(
        f"[DQ] Active trips checked: {len(rows)} | Gemini pages parsed: {gemini_ok} "
        f"| LLM sample trips seen: {gemini_items} | llm_cache rows: {cache_count}"
    )
    for w in warnings:
        print(f"[WARN] {w}")
    for e in errors:
        print(f"[FAIL] {e}")

    if errors:
        print(f"[DQ FAILED] {len(errors)} error(s) found.")
        return 1

    print("[DQ PASS] All data-quality checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(run_checks())
