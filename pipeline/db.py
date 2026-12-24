"""DuckDB Gold warehouse schema, insert-new-only snapshot writer & run audit log."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import uuid
from pathlib import Path
from typing import Any

import duckdb

from .config import DATA_DIR, DB_PATH

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS regions (
    region_id VARCHAR PRIMARY KEY,
    name VARCHAR NOT NULL,
    biome_theme VARCHAR NOT NULL,
    zoom_bounds_json VARCHAR NOT NULL,
    center_x DOUBLE NOT NULL,
    center_y DOUBLE NOT NULL,
    cluster_min_zoom DOUBLE NOT NULL
);

CREATE TABLE IF NOT EXISTS hubs (
    hub_id VARCHAR PRIMARY KEY,
    name VARCHAR NOT NULL,
    code VARCHAR NOT NULL,
    map_x DOUBLE NOT NULL,
    map_y DOUBLE NOT NULL,
    flag_accent VARCHAR NOT NULL,
    is_mvp_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS operators (
    operator_id VARCHAR PRIMARY KEY,
    name VARCHAR NOT NULL,
    short_badge VARCHAR,
    website VARCHAR NOT NULL,
    scope VARCHAR NOT NULL,
    regions_json VARCHAR NOT NULL,
    primary_hubs_json VARCHAR NOT NULL,
    gateway_starts_json VARCHAR NOT NULL,
    start_model VARCHAR NOT NULL,
    brand_accent VARCHAR,
    typical_group_size VARCHAR,
    gender_focus VARCHAR,
    temple_risk VARCHAR,
    mvp_seed BOOLEAN DEFAULT FALSE,
    trust_notes VARCHAR,
    rating_summary VARCHAR
);

CREATE TABLE IF NOT EXISTS destinations (
    destination_id VARCHAR PRIMARY KEY,
    name VARCHAR NOT NULL,
    state VARCHAR NOT NULL,
    region_id VARCHAR NOT NULL,
    biome_theme VARCHAR NOT NULL,
    map_x DOUBLE NOT NULL,
    map_y DOUBLE NOT NULL,
    vibes_json VARCHAR NOT NULL,
    ideal_days_min INTEGER NOT NULL,
    ideal_days_max INTEGER NOT NULL,
    summary VARCHAR NOT NULL,
    permits_note VARCHAR,
    food_json VARCHAR NOT NULL,
    postcard_asset VARCHAR
);

CREATE TABLE IF NOT EXISTS destination_seasons (
    destination_id VARCHAR NOT NULL,
    month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
    weather_status VARCHAR NOT NULL,
    crowd_level VARCHAR NOT NULL,
    note VARCHAR NOT NULL,
    PRIMARY KEY (destination_id, month)
);

CREATE TABLE IF NOT EXISTS hub_reachability (
    hub_id VARCHAR NOT NULL,
    destination_id VARCHAR NOT NULL,
    approx_hours VARCHAR NOT NULL,
    mode VARCHAR NOT NULL,
    cost_min INTEGER NOT NULL,
    cost_max INTEGER NOT NULL,
    gateway_city VARCHAR,
    PRIMARY KEY (hub_id, destination_id)
);

CREATE TABLE IF NOT EXISTS trips (
    trip_id VARCHAR PRIMARY KEY,
    trip_key VARCHAR UNIQUE NOT NULL,
    operator_id VARCHAR NOT NULL,
    source_url VARCHAR NOT NULL,
    title VARCHAR NOT NULL,
    days INTEGER NOT NULL,
    nights INTEGER NOT NULL,
    trip_scope VARCHAR NOT NULL,
    edition_label VARCHAR,
    start_type VARCHAR NOT NULL,
    start_location_id VARCHAR NOT NULL,
    start_location_name VARCHAR NOT NULL,
    pickup_note VARCHAR,
    vibes_json VARCHAR NOT NULL,
    style_sprite VARCHAR NOT NULL,
    active_months_json VARCHAR NOT NULL,
    is_temple_pilgrimage BOOLEAN DEFAULT FALSE,
    audience_pass BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS trip_stops (
    trip_id VARCHAR NOT NULL,
    destination_id VARCHAR NOT NULL,
    stop_order INTEGER NOT NULL,
    nights_at_stop INTEGER NOT NULL,
    PRIMARY KEY (trip_id, destination_id, stop_order)
);

-- Insert-new-only history table: new row added ONLY when content_hash changes!
CREATE TABLE IF NOT EXISTS trip_snapshots (
    snapshot_id VARCHAR PRIMARY KEY,
    trip_id VARCHAR NOT NULL,
    run_id VARCHAR NOT NULL,
    content_hash VARCHAR NOT NULL,
    headline_price INTEGER NOT NULL,
    sharing_tier VARCHAR NOT NULL,
    gst_included BOOLEAN,
    est_total_price INTEGER NOT NULL,
    group_size_min INTEGER,
    group_size_max INTEGER,
    meals_summary VARCHAR,
    inclusions_json VARCHAR NOT NULL,
    exclusions_json VARCHAR NOT NULL,
    transit_summary VARCHAR,
    itinerary_json VARCHAR NOT NULL,
    next_batches_json VARCHAR NOT NULL,
    review_signal_json VARCHAR,
    scraped_at VARCHAR NOT NULL
);

CREATE TABLE IF NOT EXISTS advisories (
    advisory_id VARCHAR PRIMARY KEY,
    content_hash VARCHAR NOT NULL,
    category VARCHAR NOT NULL,
    severity VARCHAR NOT NULL,
    title VARCHAR NOT NULL,
    summary VARCHAR NOT NULL,
    affected_regions_json VARCHAR NOT NULL,
    affected_destinations_json VARCHAR NOT NULL,
    source_name VARCHAR NOT NULL,
    source_url VARCHAR NOT NULL,
    observed_at VARCHAR NOT NULL,
    expires_at VARCHAR NOT NULL,
    active_months_json VARCHAR,
    confidence VARCHAR NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_cache (
    cache_key VARCHAR PRIMARY KEY,
    model VARCHAR NOT NULL,
    response_json VARCHAR NOT NULL,
    created_at VARCHAR NOT NULL
);

CREATE TABLE IF NOT EXISTS pipeline_runs (
    run_id VARCHAR PRIMARY KEY,
    stage VARCHAR NOT NULL,
    status VARCHAR NOT NULL,
    fetched_count INTEGER DEFAULT 0,
    new_inserts INTEGER DEFAULT 0,
    changed_inserts INTEGER DEFAULT 0,
    skipped_count INTEGER DEFAULT 0,
    error_message VARCHAR,
    started_at VARCHAR NOT NULL,
    finished_at VARCHAR
);

CREATE OR REPLACE VIEW latest_trip_snapshots AS
SELECT * EXCLUDE (rn)
FROM (
    SELECT
        s.*,
        ROW_NUMBER() OVER (PARTITION BY s.trip_id ORDER BY s.scraped_at DESC, s.snapshot_id DESC) AS rn,
        LAG(s.est_total_price) OVER (PARTITION BY s.trip_id ORDER BY s.scraped_at ASC, s.snapshot_id ASC) AS prev_est_total_price
    FROM trip_snapshots s
)
WHERE rn = 1;
"""


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def compute_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def connect(db_path: Path = DB_PATH) -> duckdb.DuckDBPyConnection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(db_path))
    con.execute(SCHEMA_SQL)
    return con


def start_run(con: duckdb.DuckDBPyConnection, stage: str) -> str:
    run_id = f"{stage}-{dt.datetime.now(dt.timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6]}"
    con.execute(
        "INSERT INTO pipeline_runs (run_id, stage, status, started_at) VALUES (?, ?, 'running', ?)",
        [run_id, stage, utc_now()],
    )
    return run_id


def finish_run(
    con: duckdb.DuckDBPyConnection,
    run_id: str,
    status: str,
    fetched_count: int = 0,
    new_inserts: int = 0,
    changed_inserts: int = 0,
    skipped_count: int = 0,
    error_message: str | None = None,
) -> None:
    con.execute(
        """
        UPDATE pipeline_runs
        SET status = ?, fetched_count = ?, new_inserts = ?, changed_inserts = ?,
            skipped_count = ?, error_message = ?, finished_at = ?
        WHERE run_id = ?
        """,
        [status, fetched_count, new_inserts, changed_inserts, skipped_count, error_message, utc_now(), run_id],
    )


def insert_snapshot_if_changed(
    con: duckdb.DuckDBPyConnection,
    run_id: str,
    trip_id: str,
    snapshot_payload: dict[str, Any],
    scraped_at: str,
) -> str:
    """Append-only SCD2-lite: returns 'new', 'changed', or 'unchanged'."""
    content_hash = compute_hash(
        {
            "headline_price": snapshot_payload["headline_price"],
            "est_total_price": snapshot_payload["est_total_price"],
            "sharing_tier": snapshot_payload["sharing_tier"],
            "gst_included": snapshot_payload["gst_included"],
            "inclusions": snapshot_payload["inclusions"],
            "exclusions": snapshot_payload["exclusions"],
            "itinerary": snapshot_payload["itinerary"],
            "next_batches": snapshot_payload["next_batches"],
        }
    )

    row = con.execute(
        """
        SELECT content_hash FROM trip_snapshots
        WHERE trip_id = ?
        ORDER BY scraped_at DESC, snapshot_id DESC
        LIMIT 1
        """,
        [trip_id],
    ).fetchone()

    if row is not None and row[0] == content_hash:
        return "unchanged"

    snapshot_id = f"{trip_id}-{uuid.uuid4().hex[:8]}"
    con.execute(
        """
        INSERT INTO trip_snapshots (
            snapshot_id, trip_id, run_id, content_hash,
            headline_price, sharing_tier, gst_included, est_total_price,
            group_size_min, group_size_max, meals_summary,
            inclusions_json, exclusions_json, transit_summary,
            itinerary_json, next_batches_json, review_signal_json, scraped_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            snapshot_id,
            trip_id,
            run_id,
            content_hash,
            snapshot_payload["headline_price"],
            snapshot_payload["sharing_tier"],
            snapshot_payload["gst_included"],
            snapshot_payload["est_total_price"],
            snapshot_payload.get("group_size_min"),
            snapshot_payload.get("group_size_max"),
            snapshot_payload.get("meals_summary"),
            json.dumps(snapshot_payload["inclusions"], ensure_ascii=False),
            json.dumps(snapshot_payload["exclusions"], ensure_ascii=False),
            snapshot_payload.get("transit_summary"),
            json.dumps(snapshot_payload["itinerary"], ensure_ascii=False),
            json.dumps(snapshot_payload["next_batches"], ensure_ascii=False),
            json.dumps(snapshot_payload["review_signal"], ensure_ascii=False)
            if snapshot_payload.get("review_signal") is not None
            else None,
            scraped_at,
        ],
    )
    return "new" if row is None else "changed"
