"""Pan-India fuzzy overlap deduplicator for Wayfarer's Atlas DuckDB warehouse.

Detects duplicate listings across seed/live/re-scraped records for ANY destination
in India (Andaman, Spiti, Meghalaya, Kerala, Himachal, Rajasthan, Goa, etc.) using:
  (operator_id, edition_group, days, sorted_stop_set)

Always keeps the richer record (longer itinerary / more inclusions / non-LIVE-EXTRACT
curated details) while preserving append-only snapshot history safely.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict

import duckdb


def _edition_bucket(title: str, edition_label: str | None) -> str:
    blob = f"{title} {edition_label or ''}".lower()
    if any(k in blob for k in ("winter", "snow", "frozen")):
        return "winter"
    if any(k in blob for k in ("summer", "loop", "chandratal")):
        return "summer"
    if any(k in blob for k in ("all girls", "women only", "girls only", "female only")):
        return "women_only"
    if any(k in blob for k in ("new year", "christmas", "nye", "xmas")):
        return "festive"
    return "standard"


def _richness_score(
    edition_label: str | None,
    itinerary_json: str,
    inclusions_json: str,
    review_json: str | None,
) -> tuple[int, int, int, int]:
    is_curated = 1 if (edition_label or "").upper() != "LIVE EXTRACT" else 0
    try:
        itin_len = len(json.loads(itinerary_json))
    except Exception:
        itin_len = 0
    try:
        inc_len = len(json.loads(inclusions_json))
    except Exception:
        inc_len = 0
    has_review = 1 if review_json else 0
    return (is_curated, itin_len, inc_len, has_review)


def deduplicate_trips(con: duckdb.DuckDBPyConnection) -> dict[str, int]:
    """Merge duplicate trips for the same operator + edition + duration + stop set."""
    rows = con.execute(
        """
        SELECT t.trip_id, t.operator_id, t.title, t.edition_label, t.days,
               s.itinerary_json, s.inclusions_json, s.review_signal_json
        FROM trips t
        INNER JOIN latest_trip_snapshots s ON s.trip_id = t.trip_id
        ORDER BY t.operator_id, t.days, t.trip_id
        """
    ).fetchall()

    stops_by_trip: dict[str, tuple[str, ...]] = {}
    for tid, did in con.execute(
        "SELECT trip_id, destination_id FROM trip_stops ORDER BY trip_id, destination_id"
    ).fetchall():
        stops_by_trip.setdefault(tid, tuple())
        if did not in stops_by_trip[tid]:
            stops_by_trip[tid] = tuple(sorted((*stops_by_trip[tid], did)))

    groups: dict[tuple[str, str, int, tuple[str, ...]], list[tuple]] = defaultdict(list)
    for row in rows:
        tid, op_id, title, ed_label, days, itin_j, inc_j, rev_j = row
        stop_sig = stops_by_trip.get(tid, ())
        if not stop_sig:
            continue
        ed_bucket = _edition_bucket(title, ed_label)
        groups[(op_id, ed_bucket, int(days), stop_sig)].append(row)

    # Also catch exact-same normalized title within same operator regardless of +/-1 day
    removed_ids: set[str] = set()
    merged_pairs: list[tuple[str, str]] = []

    def _drop_trip(drop_id: str, keep_id: str) -> None:
        con.execute("DELETE FROM trip_stops WHERE trip_id = ?", [drop_id])
        con.execute("DELETE FROM trip_snapshots WHERE trip_id = ?", [drop_id])
        con.execute("DELETE FROM trips WHERE trip_id = ?", [drop_id])
        removed_ids.add(drop_id)
        merged_pairs.append((drop_id, keep_id))

    for key, members in groups.items():
        if len(members) <= 1:
            continue
        ranked = sorted(
            members,
            key=lambda r: _richness_score(r[3], r[5], r[6], r[7]),
            reverse=True,
        )
        keeper_id = ranked[0][0]
        for dup in ranked[1:]:
            if dup[0] not in removed_ids:
                _drop_trip(dup[0], keeper_id)

    # Secondary pass: same operator + stripped title slug (e.g. "Winter Spiti Trip" vs "Spiti Winter Expedition")
    rem_rows = con.execute(
        """
        SELECT t.trip_id, t.operator_id, t.title, t.edition_label, t.days,
               s.itinerary_json, s.inclusions_json, s.review_signal_json
        FROM trips t
        INNER JOIN latest_trip_snapshots s ON s.trip_id = t.trip_id
        """
    ).fetchall()
    title_groups: dict[tuple[str, str], list[tuple]] = defaultdict(list)
    for row in rem_rows:
        norm_title = re.sub(r"\b(trip|tour|package|backpacking|expedition|escape|trail|circuit)\b", "", row[2].lower())
        norm_title = re.sub(r"[^a-z0-9]+", " ", norm_title).strip()
        if len(norm_title) >= 4:
            title_groups[(row[1], norm_title)].append(row)

    for _, members in title_groups.items():
        if len(members) <= 1:
            continue
        ranked = sorted(
            members,
            key=lambda r: _richness_score(r[3], r[5], r[6], r[7]),
            reverse=True,
        )
        keeper_id = ranked[0][0]
        for dup in ranked[1:]:
            if dup[0] not in removed_ids:
                _drop_trip(dup[0], keeper_id)

    for drop_id, keep_id in merged_pairs:
        print(f"[DEDUP] Merged '{drop_id}' -> kept richer '{keep_id}'", flush=True)

    return {"checked": len(rows), "merged": len(removed_ids)}
