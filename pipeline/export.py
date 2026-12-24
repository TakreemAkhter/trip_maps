"""Gold DuckDB -> Static document-shaped JSON exporter for the Wayfarer's Atlas frontend."""

from __future__ import annotations

import json
from typing import Any

import duckdb

from .config import PUBLIC_DATA_DIR
from .db import finish_run, start_run, utc_now


def _write_json(name: str, data: Any) -> None:
    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = PUBLIC_DATA_DIR / name
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def export_frontend_bundle(con: duckdb.DuckDBPyConnection, data_mode: str = "hybrid") -> dict[str, int]:
    run_id = start_run(con, "export")
    try:
        # 1. atlas-meta.json (regions, hubs, active operators)
        region_rows = con.execute(
            "SELECT region_id, name, biome_theme, zoom_bounds_json, center_x, center_y, cluster_min_zoom "
            "FROM regions ORDER BY region_id"
        ).fetchall()
        regions = [
            {
                "region_id": r[0],
                "name": r[1],
                "biome_theme": r[2],
                "zoom_bounds": json.loads(r[3]),
                "center_x": r[4],
                "center_y": r[5],
                "cluster_min_zoom": r[6],
            }
            for r in region_rows
        ]

        hub_rows = con.execute(
            "SELECT hub_id, name, code, map_x, map_y, flag_accent "
            "FROM hubs WHERE is_mvp_active = TRUE ORDER BY hub_id"
        ).fetchall()
        hubs = [
            {"hub_id": h[0], "name": h[1], "code": h[2], "map_x": h[3], "map_y": h[4], "flag_accent": h[5]}
            for h in hub_rows
        ]

        op_rows = con.execute(
            """
            SELECT DISTINCT o.operator_id, o.name, o.short_badge, o.website, o.scope,
                            o.start_model, o.brand_accent, o.typical_group_size,
                            o.trust_notes, o.rating_summary
            FROM operators o
            INNER JOIN trips t ON t.operator_id = o.operator_id
            WHERE t.audience_pass = TRUE AND t.is_temple_pilgrimage = FALSE
            ORDER BY o.operator_id
            """
        ).fetchall()
        operators = [
            {
                "operator_id": o[0],
                "name": o[1],
                "short_badge": o[2],
                "website": o[3],
                "scope": o[4],
                "start_model": o[5],
                "brand_accent": o[6],
                "typical_group_size": o[7],
                "trust_notes": o[8],
                "rating_summary": o[9],
            }
            for o in op_rows
        ]

        meta = {
            "version": "1.0.0",
            "data_mode": "mock" if data_mode == "mock" else "live",
            "generated_at": utc_now(),
            "disclaimer": "Generated from local DuckDB Gold warehouse (Wayfarer's Atlas pipeline). Verify final prices/batches on operator websites.",
            "hubs": hubs,
            "regions": regions,
            "operators": operators,
        }

        # 2. destinations.json (nested document shape for join-free browser reads)
        dest_rows = con.execute(
            """
            SELECT destination_id, name, state, region_id, biome_theme,
                   map_x, map_y, vibes_json, ideal_days_min, ideal_days_max,
                   summary, permits_note, food_json, postcard_asset
            FROM destinations
            ORDER BY region_id, destination_id
            """
        ).fetchall()
        destinations = []
        for d in dest_rows:
            did = d[0]
            season_rows = con.execute(
                "SELECT month, weather_status, crowd_level, note FROM destination_seasons WHERE destination_id = ? ORDER BY month",
                [did],
            ).fetchall()
            seasons = {
                str(s[0]): {"weather_status": s[1], "crowd_level": s[2], "note": s[3]}
                for s in season_rows
            }
            reach_rows = con.execute(
                "SELECT hub_id, approx_hours, mode, cost_min, cost_max, gateway_city FROM hub_reachability WHERE destination_id = ?",
                [did],
            ).fetchall()
            reachability = {
                r[0]: {
                    "approx_hours": r[1],
                    "mode": r[2],
                    "cost_min": r[3],
                    "cost_max": r[4],
                    "gateway_city": r[5],
                }
                for r in reach_rows
            }
            destinations.append(
                {
                    "destination_id": did,
                    "name": d[1],
                    "state": d[2],
                    "region_id": d[3],
                    "biome_theme": d[4],
                    "map_x": d[5],
                    "map_y": d[6],
                    "vibes": json.loads(d[7]),
                    "ideal_days_min": d[8],
                    "ideal_days_max": d[9],
                    "summary": d[10],
                    "permits_note": d[11],
                    "food": json.loads(d[12]),
                    "postcard_asset": d[13],
                    "seasons": seasons,
                    "reachability": reachability,
                }
            )

        # 3. trips.json (strictly gated: audience_pass = TRUE AND is_temple_pilgrimage = FALSE)
        trip_rows = con.execute(
            """
            SELECT t.trip_id, t.trip_key, t.operator_id, t.source_url, t.title,
                   t.days, t.nights, t.trip_scope, t.edition_label,
                   t.start_type, t.start_location_id, t.start_location_name, t.pickup_note,
                   t.vibes_json, t.style_sprite, t.active_months_json,
                   s.headline_price, s.sharing_tier, s.gst_included, s.est_total_price,
                   s.prev_est_total_price, s.group_size_min, s.group_size_max,
                   s.meals_summary, s.inclusions_json, s.exclusions_json,
                   s.transit_summary, s.itinerary_json, s.next_batches_json,
                   s.review_signal_json, s.scraped_at
            FROM trips t
            INNER JOIN latest_trip_snapshots s ON s.trip_id = t.trip_id
            WHERE t.audience_pass = TRUE AND t.is_temple_pilgrimage = FALSE
            ORDER BY t.operator_id, t.trip_id
            """
        ).fetchall()
        trips = []
        for row in trip_rows:
            tid = row[0]
            stop_rows = con.execute(
                "SELECT destination_id, stop_order, nights_at_stop FROM trip_stops WHERE trip_id = ? ORDER BY stop_order",
                [tid],
            ).fetchall()
            stops = [{"destination_id": st[0], "stop_order": st[1], "nights_at_stop": st[2]} for st in stop_rows]
            prev_price = row[20]
            delta = int(row[19] - prev_price) if prev_price is not None else None
            trips.append(
                {
                    "trip_id": tid,
                    "trip_key": row[1],
                    "operator_id": row[2],
                    "source_url": row[3],
                    "title": row[4],
                    "days": row[5],
                    "nights": row[6],
                    "trip_scope": row[7],
                    "edition_label": row[8],
                    "stops": stops,
                    "start_type": row[9],
                    "start_location_id": row[10],
                    "start_location_name": row[11],
                    "pickup_note": row[12],
                    "headline_price": row[16],
                    "sharing_tier": row[17],
                    "gst_included": row[18],
                    "est_total_price": row[19],
                    "price_changed_delta": delta,
                    "group_size_min": row[21],
                    "group_size_max": row[22],
                    "meals_summary": row[23] or "Meals TBD",
                    "inclusions": json.loads(row[24]),
                    "exclusions": json.loads(row[25]),
                    "transit_summary": row[26] or "",
                    "vibes": json.loads(row[13]),
                    "style_sprite": row[14],
                    "active_months": json.loads(row[15]),
                    "itinerary": json.loads(row[27]),
                    "next_batches": json.loads(row[28]),
                    "review_signal": json.loads(row[29]) if row[29] else None,
                    "scraped_at": row[30],
                }
            )

        # 4. advisories.json (non-expired active advisories)
        adv_rows = con.execute(
            """
            SELECT advisory_id, category, severity, title, summary,
                   affected_regions_json, affected_destinations_json,
                   source_name, source_url, observed_at, expires_at,
                   active_months_json, confidence
            FROM advisories
            WHERE expires_at >= ?
            ORDER BY severity DESC, observed_at DESC
            """,
            [utc_now()],
        ).fetchall()
        advisories = []
        for a in adv_rows:
            item = {
                "advisory_id": a[0],
                "category": a[1],
                "severity": a[2],
                "title": a[3],
                "summary": a[4],
                "affected_regions": json.loads(a[5]),
                "affected_destinations": json.loads(a[6]),
                "source_name": a[7],
                "source_url": a[8],
                "observed_at": a[9],
                "expires_at": a[10],
                "confidence": a[12],
            }
            if a[11]:
                item["active_months"] = json.loads(a[11])
            advisories.append(item)

        _write_json("atlas-meta.json", meta)
        _write_json("destinations.json", destinations)
        _write_json("trips.json", trips)
        _write_json("advisories.json", advisories)

        finish_run(con, run_id, "ok", len(trips), len(destinations), 0, 0)
        return {
            "hubs": len(hubs),
            "regions": len(regions),
            "destinations": len(destinations),
            "trips": len(trips),
            "advisories": len(advisories),
        }
    except Exception as exc:
        finish_run(con, run_id, "failed", 0, 0, 0, 0, str(exc))
        raise
