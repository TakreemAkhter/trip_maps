"""Reusable, idempotent trip_stops linker & circuit-scope synchronizer.

Scans every active trip's title + latest itinerary so multi-stop circuits
(e.g., Rajasthan Jaipur -> Udaipur -> Jaisalmer, Meghalaya Shillong -> Cherrapunji
-> Dawki, Manali -> Kasol -> Jibhi) stay completely linked to all matching map pins.
"""

from __future__ import annotations

import json
import re

import duckdb

# Ordered unambiguous place aliases per destination_id (safe for both title & itinerary checks).
# Excludes overly broad state names ("rajasthan", "himachal", "kerala", "uttarakhand", "meghalaya")
# so a single-spot trip doesn't falsely expand to every pin in a state.
DEST_STOP_ALIASES: dict[str, tuple[str, ...]] = {
    "spiti": ("spiti", "kaza", "chandratal", "tabo", "key monastery", "langza", "komic", "hikkim"),
    "kasol": ("kasol", "tosh", "kheerganga", "parvati valley"),
    "manali": ("manali", "solang", "sissu", "atal tunnel"),
    "jibhi_tirthan": ("jibhi", "tirthan", "jalori", "serolsar", "shoja"),
    "bir": ("bir billing", "dharamshala", "mcleodganj", "triund"),
    "leh": ("leh", "ladakh", "pangong", "nubra", "khardung", "hanle", "zanskar"),
    "kashmir": ("kashmir", "srinagar", "gulmarg", "pahalgam", "sonamarg", "dal lake"),
    "rishikesh": ("rishikesh", "chopta", "tungnath", "chandrashila", "nag tibba"),
    "kedarkantha": ("kedarkantha", "sankri"),
    "kutch": ("kutch", "dhordo", "dholavira", "white rann"),
    "jaisalmer": ("jaisalmer", "sam sand", "kuldhara", "longewala"),
    "jaipur": ("jaipur", "amber fort", "amer fort", "hawa mahal", "nahargarh", "pushkar"),
    "udaipur": ("udaipur", "lake pichola", "fateh sagar", "kumbhalgarh"),
    "goa": ("goa", "anjuna", "baga", "panaji", "fontainhas", "palolem", "arambol", "morjim"),
    "gokarna": ("gokarna", "honnavar", "om beach", "kudle"),
    "coorg": ("coorg", "madikeri", "chikmagalur", "chikkamagaluru", "kudremukh", "tadiandamol", "sakleshpur"),
    "hampi": ("hampi", "hospet", "sanapur", "hippie island"),
    "wayanad": ("wayanad", "chembra", "edakkal", "kalpetta"),
    "munnar": ("munnar", "kolukkumalai", "mattupetty", "eravikulam"),
    "alleppey": ("alleppey", "alappuzha"),
    "varkala": ("varkala", "munroe island"),
    "shillong": ("shillong", "umiam", "laitlum"),
    "cherrapunji": ("cherrapunji", "cherrapunjee", "sohra", "nongriat", "nohkalikai", "wei sawdong"),
    "dawki": ("dawki", "shnongpdeng", "umngot"),
    "tawang": ("tawang", "sela pass", "bomdila", "dirang", "bumla"),
    "port_blair": ("port blair", "cellular jail", "ross island"),
    "havelock": ("havelock", "swaraj dweep", "radhanagar"),
    "neil": ("neil island", "shaheed dweep"),
}


def find_mentioned_destinations(
    title: str,
    itinerary_json: str | None,
    valid_dests: set[str],
) -> list[tuple[int, str]]:
    """Return [(first_char_index, destination_id), ...] ordered by appearance."""
    itin_text = ""
    if itinerary_json:
        try:
            items = json.loads(itinerary_json)
            if isinstance(items, list):
                itin_text = " ".join(f"{d.get('title', '')} {d.get('summary', '')}" for d in items)
        except Exception:
            pass
    blob = f"{title} {itin_text}".lower()

    found: list[tuple[int, str]] = []
    for dest_id, aliases in DEST_STOP_ALIASES.items():
        if dest_id not in valid_dests:
            continue
        earliest: int | None = None
        for alias in aliases:
            m = re.search(rf"(?<![a-z]){re.escape(alias)}(?![a-z])", blob)
            if m and (earliest is None or m.start() < earliest):
                earliest = m.start()
        if earliest is not None:
            found.append((earliest, dest_id))
    found.sort(key=lambda pair: pair[0])
    return found


def backfill_trip_stops(con: duckdb.DuckDBPyConnection) -> dict[str, int]:
    """Ensure every active trip links all destinations explicitly named in its title/itinerary."""
    valid_dests = {r[0] for r in con.execute("SELECT destination_id FROM destinations").fetchall()}
    existing_rows = con.execute("SELECT trip_id, destination_id, stop_order FROM trip_stops ORDER BY trip_id, stop_order").fetchall()
    stops_by_trip: dict[str, list[str]] = {}
    for tid, did, _ in existing_rows:
        stops_by_trip.setdefault(tid, []).append(did)

    trips = con.execute(
        """
        SELECT t.trip_id, t.title, t.trip_scope, COALESCE(s.itinerary_json, '[]')
        FROM trips t
        LEFT JOIN latest_trip_snapshots s ON s.trip_id = t.trip_id
        WHERE t.audience_pass = TRUE AND t.is_temple_pilgrimage = FALSE
        """
    ).fetchall()

    trips_updated = 0
    stops_added = 0

    for tid, title, curr_scope, itin_json in trips:
        curr = stops_by_trip.get(tid, [])
        mentioned = [did for _, did in find_mentioned_destinations(title, itin_json, valid_dests)]
        missing = [did for did in mentioned if did not in curr]
        if not missing:
            continue

        # Prefer natural route order across title+itinerary; preserve any existing fallback stop not explicitly named
        merged = list(mentioned) + [did for did in curr if did not in mentioned]
        con.execute("DELETE FROM trip_stops WHERE trip_id = ?", [tid])
        for idx, did in enumerate(merged, start=1):
            con.execute(
                "INSERT INTO trip_stops (trip_id, destination_id, stop_order, nights_at_stop) VALUES (?, ?, ?, 1)",
                [tid, did, idx],
            )
        new_scope = "multi_spot_circuit" if len(merged) > 1 else "single_spot"
        if new_scope != curr_scope:
            con.execute("UPDATE trips SET trip_scope = ? WHERE trip_id = ?", [new_scope, tid])

        trips_updated += 1
        stops_added += len(missing)

    return {"trips_updated": trips_updated, "stops_added": stops_added}
