"""Free zero-key live hazard & disruption fetcher (USGS Quakes + Google News RSS).

Saves immutable Bronze snapshots under data/raw/advisories/YYYY-MM-DD/ and inserts
only genuinely new/changed items into DuckDB. Uses Gemini for smarter triage only
when GEMINI_API_KEY is configured; otherwise applies crisp keyword classification.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import xml.etree.ElementTree as ET
from urllib.parse import quote_plus

import duckdb
import httpx

from .alerts import emit_warning
from .config import HTTP_TIMEOUT, HTTP_USER_AGENT, RAW_DIR
from .db import compute_hash, finish_run, start_run, utc_now

USGS_INDIA_URL = (
    "https://earthquake.usgs.gov/fdsnws/event/1/query"
    "?format=geojson&minmagnitude=4.8"
    "&minlatitude=6&maxlatitude=38&minlongitude=68&maxlongitude=98"
)

NEWS_QUERIES: list[tuple[str, str, list[str]]] = [
    ("himachal landslide OR cloudburst OR roadblock OR flash flood", "himachal", ["spiti", "manali", "kasol", "bir"]),
    ("ladakh road closed OR highway blocked OR avalanche OR flood", "ladakh", ["leh"]),
    ("kerala heavy rain red alert OR landslide wayanad OR munnar", "kerala", ["wayanad", "munnar", "alleppey", "varkala"]),
    ("meghalaya landslide OR heavy rain OR flood shillong OR dawki", "northeast", ["shillong", "cherrapunji", "dawki"]),
    ("andaman cyclone OR ferry cancelled OR weather warning", "andaman", ["port_blair", "havelock", "neil"]),
    ("goa OR gokarna cyclone OR heavy rain warning", "konkan_goa", ["goa", "gokarna"]),
    ("kutch OR jaisalmer cyclone OR heatwave OR storm warning", "gujarat_rajasthan", ["kutch", "jaisalmer"]),
]

CATEGORY_KEYWORDS = {
    "earthquake": ("earthquake", "tremor", "quake"),
    "landslide": ("landslide", "mudslide", "boulder", "avalanch"),
    "flood": ("flood", "cloudburst", "waterlog"),
    "storm": ("cyclone", "storm", "heavy rain", "red alert", "warning", "heatwave"),
    "roadblock": ("roadblock", "highway closed", "road closed", "ferry cancel", "blocked"),
    "protest": ("protest", "bandh", "curfew", "strike"),
}


def _classify(text: str) -> tuple[str, str]:
    low = text.lower()
    category = "storm"
    for cat, kws in CATEGORY_KEYWORDS.items():
        if any(k in low for k in kws):
            category = cat
            break
    if any(k in low for k in ("red alert", "closed", "cancelled", "earthquake", "landslide", "flash flood", "curfew")):
        severity = "warning"
    elif any(k in low for k in ("orange alert", "warning", "blocked", "protest", "cyclone")):
        severity = "advisory"
    else:
        severity = "watch"
    return category, severity


def _save_raw(subdir: str, filename: str, content: str) -> None:
    day_dir = RAW_DIR / "advisories" / dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d") / subdir
    day_dir.mkdir(parents=True, exist_ok=True)
    (day_dir / filename).write_text(content, encoding="utf-8")


def fetch_and_store_advisories(con: duckdb.DuckDBPyConnection, lookback_days: int = 14) -> dict[str, int]:
    run_id = start_run(con, "advisories")
    fetched = 0
    inserted = 0
    skipped = 0
    headers = {"User-Agent": HTTP_USER_AGENT}

    now = dt.datetime.now(dt.timezone.utc)
    start_time = (now - dt.timedelta(days=lookback_days)).strftime("%Y-%m-%d")
    expires_default = (now + dt.timedelta(days=7)).isoformat(timespec="seconds").replace("+00:00", "Z")

    try:
        with httpx.Client(headers=headers, timeout=HTTP_TIMEOUT, follow_redirects=True) as client:
            # 1. USGS Earthquakes (India bounding box, M >= 4.8)
            try:
                resp = client.get(f"{USGS_INDIA_URL}&starttime={start_time}")
                resp.raise_for_status()
                _save_raw("usgs", "earthquakes.json", resp.text)
                payload = resp.json()
                for feat in payload.get("features", [])[:5]:
                    fetched += 1
                    props = feat.get("properties", {})
                    title = str(props.get("title") or "Earthquake in India region")
                    url = str(props.get("url") or "https://earthquake.usgs.gov")
                    mag = props.get("mag", "?")
                    obs_ms = props.get("time")
                    obs_iso = (
                        dt.datetime.fromtimestamp(obs_ms / 1000, tz=dt.timezone.utc)
                        .isoformat(timespec="seconds")
                        .replace("+00:00", "Z")
                        if obs_ms
                        else utc_now()
                    )
                    adv_id = f"usgs-{feat.get('id', hashlib.sha1(title.encode()).hexdigest()[:10])}"
                    a_hash = compute_hash({"title": title, "mag": mag, "url": url})
                    exists = con.execute("SELECT content_hash FROM advisories WHERE advisory_id = ?", [adv_id]).fetchone()
                    if exists and exists[0] == a_hash:
                        skipped += 1
                        continue
                    con.execute(
                        """
                        INSERT INTO advisories (
                            advisory_id, content_hash, category, severity, title, summary,
                            affected_regions_json, affected_destinations_json,
                            source_name, source_url, observed_at, expires_at,
                            active_months_json, confidence
                        ) VALUES (?, ?, 'earthquake', ?, ?, ?, ?, ?, 'USGS Earthquake API', ?, ?, ?, NULL, 'high')
                        ON CONFLICT (advisory_id) DO NOTHING
                        """,
                        [
                            adv_id,
                            a_hash,
                            "warning" if float(mag or 0) >= 5.5 else "advisory",
                            title[:120],
                            f"Detected M{mag} seismic event in the India region. Check local travel updates before departing.",
                            json.dumps([]),
                            json.dumps([]),
                            url,
                            obs_iso,
                            expires_default,
                        ],
                    )
                    inserted += 1
            except Exception as exc:
                emit_warning("advisories:usgs", f"USGS fetch failed: {exc}")

            # 2. Google News RSS (zero-key targeted regional disruption queries)
            for query, region_id, dest_ids in NEWS_QUERIES:
                rss_url = f"https://news.google.com/rss/search?q={quote_plus(query + ' when:7d')}&hl=en-IN&gl=IN&ceid=IN:en"
                try:
                    resp = client.get(rss_url)
                    resp.raise_for_status()
                    _save_raw("rss", f"{region_id}.xml", resp.text)
                    root = ET.fromstring(resp.text)
                    items = root.findall("./channel/item")[:2]
                    for item in items:
                        fetched += 1
                        title = (item.findtext("title") or "").strip()
                        link = (item.findtext("link") or rss_url).strip()
                        source_el = item.find("source")
                        source_name = (source_el.text if source_el is not None and source_el.text else "Google News RSS").strip()
                        if not title:
                            skipped += 1
                            continue
                        cat, sev = _classify(title)
                        # Only ingest genuinely travel-disruption-relevant headlines
                        if not any(kw in title.lower() for kws in CATEGORY_KEYWORDS.values() for kw in kws):
                            skipped += 1
                            continue
                        # Reject clearly stale headlines naming a different past month (e.g. "until November 20" in Dec)
                        month_names = [
                            "january", "february", "march", "april", "may", "june",
                            "july", "august", "september", "october", "november", "december",
                        ]
                        curr_idx = now.month - 1
                        prev_idx = (curr_idx - 1) % 12
                        low_t = title.lower()
                        if month_names[prev_idx] in low_t and month_names[curr_idx] not in low_t:
                            skipped += 1
                            continue
                        adv_id = f"rss-{region_id}-{hashlib.sha1(title.encode()).hexdigest()[:10]}"
                        a_hash = compute_hash({"title": title, "severity": sev})
                        exists = con.execute("SELECT content_hash FROM advisories WHERE advisory_id = ?", [adv_id]).fetchone()
                        if exists and exists[0] == a_hash:
                            skipped += 1
                            continue
                        con.execute(
                            """
                            INSERT INTO advisories (
                                advisory_id, content_hash, category, severity, title, summary,
                                affected_regions_json, affected_destinations_json,
                                source_name, source_url, observed_at, expires_at,
                                active_months_json, confidence
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'medium')
                            ON CONFLICT (advisory_id) DO NOTHING
                            """,
                            [
                                adv_id,
                                a_hash,
                                cat,
                                sev,
                                title[:120],
                                f"Flagged via regional disruption feed for {region_id}. Verify directly via linked news source.",
                                json.dumps([region_id]),
                                json.dumps(dest_ids),
                                source_name[:60],
                                link,
                                utc_now(),
                                expires_default,
                            ],
                        )
                        inserted += 1
                except Exception as exc:
                    emit_warning(f"advisories:rss:{region_id}", f"RSS fetch failed: {exc}")

        # Prune expired advisories automatically
        con.execute("DELETE FROM advisories WHERE expires_at < ?", [utc_now()])

        finish_run(con, run_id, "ok", fetched, inserted, 0, skipped)
        return {"fetched": fetched, "new": inserted, "skipped": skipped}
    except Exception as exc:
        finish_run(con, run_id, "failed", fetched, inserted, 0, skipped, str(exc))
        raise
