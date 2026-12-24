"""Seed DuckDB Gold warehouse from operators_catalog.json and baseline Atlas JSON."""

from __future__ import annotations

import json
from typing import Any

import duckdb

from .config import (
    OPERATORS_CATALOG_PATH,
    PUBLIC_DATA_DIR,
    is_temple_pilgrimage,
    passes_audience_gate,
)
from .db import compute_hash, finish_run, insert_snapshot_if_changed, start_run


def _read_json(path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def seed_warehouse(con: duckdb.DuckDBPyConnection) -> dict[str, int]:
    run_id = start_run(con, "seed")
    fetched = 0
    new_inserts = 0
    changed_inserts = 0
    skipped = 0

    try:
        meta = _read_json(PUBLIC_DATA_DIR / "atlas-meta.json")
        catalog = _read_json(OPERATORS_CATALOG_PATH)
        destinations = _read_json(PUBLIC_DATA_DIR / "destinations.json")
        trips = _read_json(PUBLIC_DATA_DIR / "trips.json")
        advisories = _read_json(PUBLIC_DATA_DIR / "advisories.json")

        # 1. Regions
        for r in meta["regions"]:
            con.execute(
                """
                INSERT INTO regions (region_id, name, biome_theme, zoom_bounds_json, center_x, center_y, cluster_min_zoom)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (region_id) DO UPDATE SET
                    name = excluded.name,
                    biome_theme = excluded.biome_theme,
                    zoom_bounds_json = excluded.zoom_bounds_json,
                    center_x = excluded.center_x,
                    center_y = excluded.center_y,
                    cluster_min_zoom = excluded.cluster_min_zoom
                """,
                [
                    r["region_id"],
                    r["name"],
                    r["biome_theme"],
                    json.dumps(r["zoom_bounds"]),
                    r["center_x"],
                    r["center_y"],
                    r["cluster_min_zoom"],
                ],
            )

        # 2. Hubs (4 MVP)
        for h in meta["hubs"]:
            con.execute(
                """
                INSERT INTO hubs (hub_id, name, code, map_x, map_y, flag_accent, is_mvp_active)
                VALUES (?, ?, ?, ?, ?, ?, TRUE)
                ON CONFLICT (hub_id) DO UPDATE SET
                    name = excluded.name,
                    code = excluded.code,
                    map_x = excluded.map_x,
                    map_y = excluded.map_y,
                    flag_accent = excluded.flag_accent
                """,
                [h["hub_id"], h["name"], h["code"], h["map_x"], h["map_y"], h["flag_accent"]],
            )

        # 3. Operators (ALL 24 from catalog, enriched with UI badges for MVP 6)
        ui_ops = {o["operator_id"]: o for o in meta["operators"]}
        for op in catalog["operators"]:
            ui = ui_ops.get(op["operator_id"], {})
            initials = "".join(part[0] for part in op["name"].split()[:2]).upper()
            con.execute(
                """
                INSERT INTO operators (
                    operator_id, name, short_badge, website, scope,
                    regions_json, primary_hubs_json, gateway_starts_json, start_model,
                    brand_accent, typical_group_size, gender_focus, temple_risk, mvp_seed,
                    trust_notes, rating_summary
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (operator_id) DO UPDATE SET
                    name = excluded.name,
                    website = excluded.website,
                    scope = excluded.scope,
                    regions_json = excluded.regions_json,
                    primary_hubs_json = excluded.primary_hubs_json,
                    gateway_starts_json = excluded.gateway_starts_json,
                    start_model = excluded.start_model,
                    mvp_seed = excluded.mvp_seed,
                    trust_notes = excluded.trust_notes
                """,
                [
                    op["operator_id"],
                    op["name"],
                    ui.get("short_badge", initials),
                    op["website"],
                    op["scope"],
                    json.dumps(op.get("regions", [])),
                    json.dumps(op.get("primary_hubs", [])),
                    json.dumps(op.get("gateway_starts", [])),
                    op.get("start_model", "mixed"),
                    ui.get("brand_accent", "#4A89C7"),
                    ui.get("typical_group_size", "Size TBD"),
                    op.get("gender_focus", "all"),
                    op.get("temple_risk", "low"),
                    bool(op.get("mvp_seed", False)),
                    ui.get("trust_notes", op.get("notes", "")),
                    ui.get("rating_summary"),
                ],
            )

        # 4. Destinations + Seasons + Hub Reachability
        for d in destinations:
            con.execute(
                """
                INSERT INTO destinations (
                    destination_id, name, state, region_id, biome_theme,
                    map_x, map_y, vibes_json, ideal_days_min, ideal_days_max,
                    summary, permits_note, food_json, postcard_asset
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (destination_id) DO UPDATE SET
                    name = excluded.name,
                    state = excluded.state,
                    region_id = excluded.region_id,
                    biome_theme = excluded.biome_theme,
                    map_x = excluded.map_x,
                    map_y = excluded.map_y,
                    vibes_json = excluded.vibes_json,
                    ideal_days_min = excluded.ideal_days_min,
                    ideal_days_max = excluded.ideal_days_max,
                    summary = excluded.summary,
                    permits_note = excluded.permits_note,
                    food_json = excluded.food_json,
                    postcard_asset = excluded.postcard_asset
                """,
                [
                    d["destination_id"],
                    d["name"],
                    d["state"],
                    d["region_id"],
                    d["biome_theme"],
                    d["map_x"],
                    d["map_y"],
                    json.dumps(d["vibes"]),
                    d["ideal_days_min"],
                    d["ideal_days_max"],
                    d["summary"],
                    d.get("permits_note"),
                    json.dumps(d["food"], ensure_ascii=False),
                    d.get("postcard_asset"),
                ],
            )

            for m_str, s in d["seasons"].items():
                con.execute(
                    """
                    INSERT INTO destination_seasons (destination_id, month, weather_status, crowd_level, note)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT (destination_id, month) DO UPDATE SET
                        weather_status = excluded.weather_status,
                        crowd_level = excluded.crowd_level,
                        note = excluded.note
                    """,
                    [d["destination_id"], int(m_str), s["weather_status"], s["crowd_level"], s["note"]],
                )

            for hub_id, r in d["reachability"].items():
                con.execute(
                    """
                    INSERT INTO hub_reachability (hub_id, destination_id, approx_hours, mode, cost_min, cost_max, gateway_city)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (hub_id, destination_id) DO UPDATE SET
                        approx_hours = excluded.approx_hours,
                        mode = excluded.mode,
                        cost_min = excluded.cost_min,
                        cost_max = excluded.cost_max,
                        gateway_city = excluded.gateway_city
                    """,
                    [
                        hub_id,
                        d["destination_id"],
                        r["approx_hours"],
                        r["mode"],
                        r["cost_min"],
                        r["cost_max"],
                        r.get("gateway_city"),
                    ],
                )

        # 5. Trips + M:N trip_stops + Insert-new-only trip_snapshots
        for t in trips:
            fetched += 1
            temple_flag = is_temple_pilgrimage(t["title"])
            aud_ok = passes_audience_gate(t["title"])
            scope = "multi_spot_circuit" if len(t["stops"]) >= 2 else "single_spot"

            con.execute(
                """
                INSERT INTO trips (
                    trip_id, trip_key, operator_id, source_url, title,
                    days, nights, trip_scope, edition_label,
                    start_type, start_location_id, start_location_name, pickup_note,
                    vibes_json, style_sprite, active_months_json,
                    is_temple_pilgrimage, audience_pass
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (trip_id) DO UPDATE SET
                    title = excluded.title,
                    trip_scope = excluded.trip_scope,
                    start_type = excluded.start_type,
                    start_location_id = excluded.start_location_id,
                    start_location_name = excluded.start_location_name,
                    active_months_json = excluded.active_months_json,
                    is_temple_pilgrimage = excluded.is_temple_pilgrimage,
                    audience_pass = excluded.audience_pass
                """,
                [
                    t["trip_id"],
                    t["trip_key"],
                    t["operator_id"],
                    t["source_url"],
                    t["title"],
                    t["days"],
                    t["nights"],
                    scope,
                    t.get("edition_label"),
                    t["start_type"],
                    t["start_location_id"],
                    t["start_location_name"],
                    t.get("pickup_note"),
                    json.dumps(t["vibes"]),
                    t["style_sprite"],
                    json.dumps(t["active_months"]),
                    temple_flag,
                    aud_ok,
                ],
            )

            con.execute("DELETE FROM trip_stops WHERE trip_id = ?", [t["trip_id"]])
            for s in t["stops"]:
                con.execute(
                    "INSERT INTO trip_stops (trip_id, destination_id, stop_order, nights_at_stop) VALUES (?, ?, ?, ?)",
                    [t["trip_id"], s["destination_id"], s["stop_order"], s["nights_at_stop"]],
                )

            outcome = insert_snapshot_if_changed(con, run_id, t["trip_id"], t, t["scraped_at"])
            if outcome == "new":
                new_inserts += 1
            elif outcome == "changed":
                changed_inserts += 1
            else:
                skipped += 1

        # 6. Baseline Advisories (insert-new-only by content hash)
        for a in advisories:
            a_hash = compute_hash({"title": a["title"], "summary": a["summary"], "severity": a["severity"]})
            exists = con.execute(
                "SELECT content_hash FROM advisories WHERE advisory_id = ?", [a["advisory_id"]]
            ).fetchone()
            if exists and exists[0] == a_hash:
                continue
            con.execute(
                """
                INSERT INTO advisories (
                    advisory_id, content_hash, category, severity, title, summary,
                    affected_regions_json, affected_destinations_json,
                    source_name, source_url, observed_at, expires_at,
                    active_months_json, confidence
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (advisory_id) DO UPDATE SET
                    content_hash = excluded.content_hash,
                    severity = excluded.severity,
                    summary = excluded.summary,
                    expires_at = excluded.expires_at,
                    active_months_json = excluded.active_months_json
                """,
                [
                    a["advisory_id"],
                    a_hash,
                    a["category"],
                    a["severity"],
                    a["title"],
                    a["summary"],
                    json.dumps(a["affected_regions"]),
                    json.dumps(a["affected_destinations"]),
                    a["source_name"],
                    a["source_url"],
                    a["observed_at"],
                    a["expires_at"],
                    json.dumps(a.get("active_months")) if a.get("active_months") else None,
                    a["confidence"],
                ],
            )

        finish_run(con, run_id, "ok", fetched, new_inserts, changed_inserts, skipped)
        return {"fetched": fetched, "new": new_inserts, "changed": changed_inserts, "skipped": skipped}
    except Exception as exc:
        finish_run(con, run_id, "failed", fetched, new_inserts, changed_inserts, skipped, str(exc))
        raise
